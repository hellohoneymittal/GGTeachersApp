/* Create Exam Datesheet - Invigilation Assignment Utility
 * APIs:
 * GET_ALL_CLASS_TIMETABLE - teacher list and timetable
 * GET_DATESHEET           - examination schedule
 * GET_EXAM_DUTIES         - fetch saved invigilation assignments
 * SAVE_EXAM_DUTIES        - save/update invigilation assignments
 */

let cdsTimetableData = {};
let cdsTeacherList = [];
let cdsExamSchedule = {};
let cdsDates = [];
let cdsSlotsByDate = {};
let cdsCurrentRows = [];
let cdsEntries = [];
let cdsCurrentDate = "";
let cdsCurrentSlot = "";

const CDS_TWO_INVIGILATOR_SUBJECTS = ["Computers", "Bhagavad Gita"];

function cdsRequiresTwoInvigilators(subject) {
  const normalizedSubject = String(subject || "")
    .trim()
    .toLowerCase();

  return CDS_TWO_INVIGILATOR_SUBJECTS.some(
    (s) => String(s).trim().toLowerCase() === normalizedSubject,
  );
}

function cdsGetRowInvigilators(row) {
  if (Array.isArray(row.invigilators)) {
    return row.invigilators.filter(Boolean);
  }

  // Backward compatibility with previously saved single-teacher records.
  return row.teacher ? [row.teacher] : [];
}

/* =========================================================
   OPEN UTILITY
========================================================= */

async function openCreateDateSheetWindow() {
  try {
    const [timetableResult, datesheetResult, dutiesResult] = await Promise.all([
      CALL_API_CF_WITHOUT_LOADING("GET_ALL_CLASS_TIMETABLE", {}),
      CALL_API_CF_WITHOUT_LOADING("GET_DATESHEET", {}),
      CALL_API_CF_WITHOUT_LOADING("GET_EXAM_DUTIES", {}),
    ]);

    // Validate all three responses
    if (
      !timetableResult?.status ||
      !timetableResult.data ||
      typeof timetableResult.data === "string"
    ) {
      throw new Error(
        typeof timetableResult?.data === "string"
          ? timetableResult.data
          : "Unable to fetch the class timetable.",
      );
    }

    if (
      !datesheetResult?.status ||
      !datesheetResult.data ||
      typeof datesheetResult.data === "string"
    ) {
      throw new Error(
        typeof datesheetResult?.data === "string"
          ? datesheetResult.data
          : "Unable to fetch the examination datesheet.",
      );
    }

    if (
      !dutiesResult?.status ||
      !dutiesResult.data ||
      typeof dutiesResult.data === "string"
    ) {
      throw new Error(
        typeof dutiesResult?.data === "string"
          ? dutiesResult.data
          : "Unable to fetch saved invigilation assignments.",
      );
    }

    // Process responses
    cdsTimetableData = timetableResult.data.output || {};

    cdsTeacherList = Array.isArray(timetableResult.data.teacherList)
      ? timetableResult.data.teacherList
      : [];

    cdsExamSchedule = cdsGetDatesheetOutput(datesheetResult.data);

    const savedAssignments = Array.isArray(dutiesResult.data.assignments)
      ? dutiesResult.data.assignments
      : [];

    cdsEntries = savedAssignments.map((e) => ({
      date: e.date,
      slot: e.slot,
      className: e.className,
      subject: e.subject,
      invigilators: Array.isArray(e.invigilators)
        ? e.invigilators.filter(Boolean)
        : e.teacher
          ? [e.teacher]
          : [],
    }));

    console.log("Loaded assignments:", cdsEntries);

    if (!cdsTeacherList.length) {
      throw new Error("The teacher list is empty in the class timetable.");
    }

    cdsCurrentRows = [];
    cdsCurrentDate = "";
    cdsCurrentSlot = "";

    cdsBuildScheduleIndex();
    cdsFillDateDropdown();
    cdsFillSlotDropdown();
    cdsRenderAssignmentRows();
    cdsRenderDraftAssignments();
    cdsUpdateFinalSubmitButton();

    IsLoading(false);

    // Open the next window after all processing is complete
    SHOW_SPECIFIC_DIV("createExamDatesheetPopup");
  } catch (error) {
    console.error("Create datesheet error:", error);
    IsLoading(false);
    SHOW_ERROR_POPUP(
      error.message || "Unable to load the examination datesheet.",
    );
  }
}

function cdsGetDatesheetOutput(data) {
  if (data && data.output && typeof data.output === "object") {
    return data.output;
  }

  return data && typeof data === "object" ? data : {};
}

/* =========================================================
   GENERAL HELPERS
========================================================= */

function cdsEscape(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}

function cdsParseDate(dateText) {
  const m = String(dateText).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);

  if (!m) return null;

  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

function cdsFormatDate(dateText) {
  const d = cdsParseDate(dateText);

  if (!d) return dateText;

  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function cdsIsSlotKey(key) {
  return /^\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*$/.test(String(key));
}

function cdsGetSlotStart(slot) {
  return String(slot || "")
    .split("-")[0]
    .trim();
}

/* =========================================================
   BUILD EXAM SCHEDULE INDEX
========================================================= */

function cdsBuildScheduleIndex() {
  cdsSlotsByDate = {};

  const dateSet = new Set();

  Object.entries(cdsExamSchedule || {}).forEach(
    ([className, classSchedule]) => {
      // Exclude all Keshava classes.
      if (/keshava/i.test(className)) return;

      if (
        !classSchedule ||
        typeof classSchedule !== "object" ||
        Array.isArray(classSchedule)
      )
        return;

      Object.entries(classSchedule).forEach(([dateText, dayData]) => {
        if (
          !cdsParseDate(dateText) ||
          !dayData ||
          typeof dayData !== "object" ||
          Array.isArray(dayData)
        )
          return;

        Object.entries(dayData).forEach(([slotText, subjectValue]) => {
          // Ignore Date/Time, status and other metadata.
          if (!cdsIsSlotKey(slotText) || typeof subjectValue !== "string")
            return;

          const subject = subjectValue.trim();

          if (
            !subject ||
            /no upcoming exams|datesheet will be updated/i.test(subject)
          )
            return;

          dateSet.add(dateText);

          if (!cdsSlotsByDate[dateText]) {
            cdsSlotsByDate[dateText] = {};
          }

          if (!cdsSlotsByDate[dateText][slotText]) {
            cdsSlotsByDate[dateText][slotText] = [];
          }

          cdsSlotsByDate[dateText][slotText].push({
            className,
            subject,
          });
        });
      });
    },
  );

  cdsDates = [...dateSet]
    .filter((d) => Object.keys(cdsSlotsByDate[d] || {}).length)
    .sort((a, b) => cdsParseDate(a) - cdsParseDate(b));

  // Sort classes alphabetically within each slot.
  Object.values(cdsSlotsByDate).forEach((slotMap) => {
    Object.values(slotMap).forEach((rows) => {
      rows.sort((a, b) =>
        a.className.localeCompare(b.className, undefined, { numeric: true }),
      );
    });
  });
}

/* =========================================================
   DATE AND SLOT DROPDOWNS
========================================================= */

function cdsFillSelectElement(selectId, options, placeholder) {
  const el = document.getElementById(selectId);

  if (!el) return;

  el.innerHTML =
    `<option value="">${cdsEscape(placeholder)}</option>` +
    options
      .map(
        (x) =>
          `<option value="${cdsEscape(x.value)}">${cdsEscape(x.label)}</option>`,
      )
      .join("");
}

function cdsFillDateDropdown() {
  cdsFillSelectElement(
    "cdsDate",
    cdsDates.map((d) => ({
      value: d,
      label: cdsFormatDate(d),
    })),
    "Select Exam Date",
  );

  const dateEl = document.getElementById("cdsDate");

  if (dateEl) {
    dateEl.onchange = () => {
      cdsCurrentDate = dateEl.value;
      cdsCurrentSlot = "";

      cdsFillSlotDropdown();
      cdsRenderAssignmentRows();
    };
  }

  const note = document.getElementById("cdsScheduleMessage");

  if (!cdsDates.length) {
    if (note) {
      note.textContent =
        "No upcoming examination slots were found in the datesheet.";
    }
  } else {
    if (note) {
      note.textContent = "Select an exam date and slot to assign invigilators.";
    }
  }
}

function cdsFillSlotDropdown() {
  const slots = Object.keys(cdsSlotsByDate[cdsCurrentDate] || {}).sort((a, b) =>
    cdsGetSlotStart(a).localeCompare(cdsGetSlotStart(b)),
  );

  cdsFillSelectElement(
    "cdsSlot",
    slots.map((s) => ({
      value: s,
      label: s,
    })),
    "Select Time Slot",
  );

  const slotEl = document.getElementById("cdsSlot");

  if (slotEl) {
    slotEl.onchange = () => {
      cdsCurrentSlot = slotEl.value;
      cdsRenderAssignmentRows();
    };
  }
}

/* =========================================================
   SUBJECT TEACHER IDENTIFICATION
========================================================= */

function cdsTeacherFromCell(value) {
  if (typeof value !== "string") return "";

  const lines = value
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

  return lines.length > 1 && lines[1] !== "(Subject Teacher)"
    ? lines[1].replace(/^\(|\)$/g, "").trim()
    : "";
}

// Retain the existing subject-teacher restriction.
function cdsTeacherTeachesClassSubject(teacher, className, subjectText) {
  const periods = cdsTimetableData[className] || {};

  const targetSubjects = String(subjectText)
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  return Object.values(periods).some((period) =>
    Object.entries(period || {}).some(([day, value]) => {
      if (day === "Time/Day" || typeof value !== "string") {
        return false;
      }

      const timetableSubject = value.split("\n")[0].trim();

      return (
        targetSubjects.includes(timetableSubject) &&
        cdsTeacherFromCell(value) === teacher
      );
    }),
  );
}

/* =========================================================
   TEACHER AVAILABILITY
========================================================= */

function cdsGetTeacherAssignmentCount(teacher) {
  const savedCount = cdsEntries.filter((e) =>
    cdsGetRowInvigilators(e).includes(teacher),
  ).length;

  const savedIds = new Set(cdsEntries.map((e) => e.id));

  const currentDraftCount = cdsCurrentRows.filter(
    (row) =>
      cdsGetRowInvigilators(row).includes(teacher) && !savedIds.has(row.id),
  ).length;

  return savedCount + currentDraftCount;
}

function cdsGetTeacherStatus(teacher, row) {
  if (cdsTeacherTeachesClassSubject(teacher, row.className, row.subject)) {
    return {
      level: "red",
      text: "Unavailable — teaches this class and subject",
    };
  }

  const currentStartTime = cdsGetSlotStart(cdsCurrentSlot);

  const sameDateEntries = cdsEntries.filter(
    (e) =>
      e.date === cdsCurrentDate &&
      e.id !== row.id &&
      cdsGetRowInvigilators(e).includes(teacher),
  );

  const assignedToAnotherCurrentRow = cdsCurrentRows.some(
    (r) => r.id !== row.id && cdsGetRowInvigilators(r).includes(teacher),
  );

  const alreadyAssignedSameStartTime = sameDateEntries.some(
    (e) => cdsGetSlotStart(e.slot) === currentStartTime,
  );

  if (alreadyAssignedSameStartTime || assignedToAnotherCurrentRow) {
    return {
      level: "red",
      text: "Unavailable — already assigned in the same time slot",
    };
  }

  const assignedInAnotherSlot = sameDateEntries.some(
    (e) => cdsGetSlotStart(e.slot) !== currentStartTime,
  );

  if (assignedInAnotherSlot) {
    return {
      level: "yellow",
      text: "Assigned in another time slot — selectable",
    };
  }

  return {
    level: "green",
    text: "Available",
  };
}

function cdsGetAllTeachersSorted() {
  return [
    ...new Set(
      cdsTeacherList
        .map((t) => (typeof t === "string" ? t : t.name || t.teacherName || ""))
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/* =========================================================
   RENDER ASSIGNMENT ROWS
========================================================= */

function cdsRenderAssignmentRows() {
  const box = document.getElementById("cdsAssignmentRows");
  if (!box) return;

  if (!cdsCurrentDate || !cdsCurrentSlot) {
    box.innerHTML =
      '<div class="cds-empty">Choose both an exam date and a time slot.</div>';
    cdsCurrentRows = [];
    return;
  }

  const scheduleRows =
    (cdsSlotsByDate[cdsCurrentDate] || {})[cdsCurrentSlot] || [];

  cdsCurrentRows = scheduleRows.map((r, index) => {
    const existing = cdsEntries.find(
      (e) =>
        e.date === cdsCurrentDate &&
        e.slot === cdsCurrentSlot &&
        e.className === r.className &&
        e.subject === r.subject,
    );

    return {
      id:
        existing?.id ||
        `cds_${index}_${cdsCurrentDate}_${cdsCurrentSlot}_${r.className}`,
      className: r.className,
      subject: r.subject,
      invigilators: existing ? cdsGetRowInvigilators(existing) : [],
    };
  });

  if (!cdsCurrentRows.length) {
    box.innerHTML =
      '<div class="cds-empty">No examination classes found for this date and slot.</div>';
    return;
  }

  box.innerHTML = `
    <div class="cds-assignment-header">
      <span>Class</span>
      <span>Subject</span>
      <span>Invigilator (search and select)</span>
    </div>

    ${cdsCurrentRows
      .map((row) => {
        const requiredCount = cdsRequiresTwoInvigilators(row.subject) ? 2 : 1;

        return `
        <div class="cds-assignment-row" data-row-id="${cdsEscape(row.id)}">
          <div class="cds-class-name">${cdsEscape(row.className)}</div>

          <div class="cds-subject-name">
            ${cdsEscape(row.subject).replace(/\n/g, "<br>")}
          </div>

          <div class="cds-teacher-picker">

            ${Array.from({ length: requiredCount }, (_, index) => {
              const selectedTeacher = row.invigilators[index] || "";

              return `
                <div class="cds-invigilator-picker">
                  <div class="cds-invigilator-heading">
                    Invigilator ${index + 1}
                  </div>

                  <input
                    type="search"
                    class="cds-teacher-search"
                    data-row-id="${cdsEscape(row.id)}"
                    data-invigilator-index="${index}"
                    placeholder="Search teacher..."
                    autocomplete="off"
                    value="${cdsEscape(selectedTeacher)}"
                  >

                  <div
                    class="cds-teacher-options"
                    id="${cdsOptionBoxId(row.id, index)}">
                  </div>

                  <div
                    class="cds-selected-label"
                    id="${cdsSelectedLabelId(row.id, index)}">
                    ${
                      selectedTeacher
                        ? `Selected: ${cdsEscape(selectedTeacher)}`
                        : "No invigilator selected"
                    }
                  </div>
                </div>
              `;
            }).join("")}

          </div>
        </div>
      `;
      })
      .join("")}

    <div class="cds-row-actions">
      <button type="button" class="green"
        onclick="cdsSaveCurrentSlotDraft()">
        Save Assignments in Draft
      </button>
    </div>
  `;

  box.querySelectorAll(".cds-teacher-search").forEach((input) => {
    input.addEventListener("input", () =>
      cdsRenderTeacherOptionsForRow(
        input.dataset.rowId,
        Number(input.dataset.invigilatorIndex),
        input.value,
      ),
    );

    input.addEventListener("focus", () =>
      cdsRenderTeacherOptionsForRow(
        input.dataset.rowId,
        Number(input.dataset.invigilatorIndex),
        input.value,
      ),
    );

    if (input.value) {
      cdsRenderTeacherOptionsForRow(
        input.dataset.rowId,
        Number(input.dataset.invigilatorIndex),
        input.value,
      );
    }
  });
}

function cdsOptionBoxId(rowId, index) {
  return (
    "cds_options_" +
    btoa(unescape(encodeURIComponent(rowId + "_" + index))).replace(
      /[^a-zA-Z0-9]/g,
      "",
    )
  );
}

function cdsSelectedLabelId(rowId, index) {
  return (
    "cds_selected_" +
    btoa(unescape(encodeURIComponent(rowId + "_" + index))).replace(
      /[^a-zA-Z0-9]/g,
      "",
    )
  );
}

/* =========================================================
   TEACHER SEARCH AND SELECTION
========================================================= */

function cdsRenderTeacherOptionsForRow(rowId, invigilatorIndex, queryText) {
  const row = cdsCurrentRows.find((r) => r.id === rowId);
  const optionBox = document.getElementById(
    cdsOptionBoxId(rowId, invigilatorIndex),
  );

  if (!row || !optionBox) return;

  const query = String(queryText || "")
    .trim()
    .toLowerCase();

  const alreadySelected = row.invigilators.filter(Boolean);

  const teachers = cdsGetAllTeachersSorted().filter((t) =>
    t.toLowerCase().includes(query),
  );

  optionBox.innerHTML =
    teachers
      .map((teacher) => {
        const isSelectedInOtherPicker = alreadySelected.some(
          (t, index) => t === teacher && index !== invigilatorIndex,
        );

        const status = isSelectedInOtherPicker
          ? {
              level: "red",
              text: "Already selected for this subject",
            }
          : cdsGetTeacherStatus(teacher, row);

        const disabled = status.level === "red";
        const count = cdsGetTeacherAssignmentCount(teacher);

        return `
      <button
        type="button"
        class="cds-teacher-option ${status.level}"
        ${disabled ? "disabled" : ""}
        data-teacher="${cdsEscape(teacher)}"
        data-row-id="${cdsEscape(rowId)}"
        data-invigilator-index="${invigilatorIndex}">

        <span>
          ${cdsEscape(teacher)}
          <small>(${count} assignment${count === 1 ? "" : "s"})</small>
        </span>

        <small class="cds-status">${cdsEscape(status.text)}</small>
      </button>
    `;
      })
      .join("") || '<div class="cds-no-match">No matching teachers.</div>';

  optionBox
    .querySelectorAll(".cds-teacher-option:not(:disabled)")
    .forEach((button) => {
      button.addEventListener("click", () =>
        cdsChooseTeacherForRow(
          button.dataset.rowId,
          Number(button.dataset.invigilatorIndex),
          button.dataset.teacher,
        ),
      );
    });
}

function cdsChooseTeacherForRow(rowId, invigilatorIndex, teacher) {
  const row = cdsCurrentRows.find((r) => r.id === rowId);
  if (!row) return;

  const alreadySelected = row.invigilators.some(
    (t, index) => t === teacher && index !== invigilatorIndex,
  );

  if (alreadySelected) {
    return SHOW_ERROR_POPUP(
      "The same teacher cannot be selected twice for one subject.",
    );
  }

  const status = cdsGetTeacherStatus(teacher, row);

  if (status.level === "red") return;

  row.invigilators[invigilatorIndex] = teacher;

  const input = document.querySelector(
    `.cds-teacher-search[data-row-id="${CSS.escape(rowId)}"][data-invigilator-index="${invigilatorIndex}"]`,
  );

  if (input) input.value = teacher;

  const label = document.getElementById(
    cdsSelectedLabelId(rowId, invigilatorIndex),
  );

  if (label) {
    label.textContent = `Selected: ${teacher} (${status.text})`;
  }

  cdsRefreshCurrentSlotTeacherLists();
}

function cdsRefreshCurrentSlotTeacherLists() {
  cdsCurrentRows.forEach((row) => {
    document
      .querySelectorAll(
        `.cds-teacher-search[data-row-id="${CSS.escape(row.id)}"]`,
      )
      .forEach((input) => {
        cdsRenderTeacherOptionsForRow(
          row.id,
          Number(input.dataset.invigilatorIndex),
          input.value,
        );
      });
  });
}

/* =========================================================
   SAVE ASSIGNMENTS
   API: SAVE_EXAM_DUTIES
========================================================= */

function cdsSaveCurrentSlotDraft() {
  if (!cdsCurrentDate || !cdsCurrentSlot) {
    return SHOW_INFO_POPUP("Select an exam date and slot first.");
  }

  const unassigned = cdsCurrentRows.filter(
    (row) => cdsGetRowInvigilators(row).length === 0,
  );

  if (unassigned.length) {
    return SHOW_INFO_POPUP(
      `Please assign at least one invigilator to every subject in this slot. Pending: ${unassigned
        .map((r) => `${r.className} - ${r.subject}`)
        .join(", ")}`,
    );
  }

  const teachers = cdsCurrentRows.flatMap(cdsGetRowInvigilators);

  if (new Set(teachers).size !== teachers.length) {
    return SHOW_ERROR_POPUP(
      "The same invigilator cannot be assigned to more than one class in the same time slot.",
    );
  }

  for (const row of cdsCurrentRows) {
    for (const teacher of cdsGetRowInvigilators(row)) {
      const status = cdsGetTeacherStatus(teacher, row);

      if (status.level === "red") {
        return SHOW_ERROR_POPUP(`${teacher}: ${status.text}`);
      }
    }
  }

  const rowsWithOneInvigilator = cdsCurrentRows.filter(
    (row) =>
      cdsRequiresTwoInvigilators(row.subject) &&
      cdsGetRowInvigilators(row).length === 1,
  );

  if (rowsWithOneInvigilator.length) {
    const subjectList = rowsWithOneInvigilator
      .map((row) => `${row.className} — ${row.subject}`)
      .join("<br>");

    return SHOW_CONFIRMATION_POPUP(
      `The following subjects require two invigilators, but only one has been selected:<br><br>
       ${subjectList}<br><br>
       Do you want to continue with one invigilator or edit the selection?`,
      () => cdsSaveCurrentSlotDraftConfirmed(),
      CLOSE_CONFIRMATION_POPUP,
      "Continue",
      "Edit",
    );
  }

  cdsSaveCurrentSlotDraftConfirmed();
}

function cdsSaveCurrentSlotDraftConfirmed() {
  cdsEntries = cdsEntries.filter(
    (e) => !(e.date === cdsCurrentDate && e.slot === cdsCurrentSlot),
  );

  cdsCurrentRows.forEach((row) => {
    cdsEntries.push({
      id: row.id,
      date: cdsCurrentDate,
      slot: cdsCurrentSlot,
      className: row.className,
      subject: row.subject,
      invigilators: [...cdsGetRowInvigilators(row)],
    });
  });

  cdsRenderDraftAssignments();
  cdsRefreshCurrentSlotTeacherLists();

  SHOW_SUCCESS_POPUP(
    "Draft assignments saved. Final submission will be available after all examination slots are completed.",
  );
}

function cdsCheckAllSlotsComplete() {
  const pending = [];

  Object.entries(cdsSlotsByDate).forEach(([date, slots]) => {
    Object.entries(slots).forEach(([slot, rows]) => {
      rows.forEach((row) => {
        const assignment = cdsEntries.find(
          (e) =>
            e.date === date &&
            e.slot === slot &&
            e.className === row.className &&
            e.subject === row.subject,
        );

        if (!assignment || cdsGetRowInvigilators(assignment).length === 0) {
          pending.push({
            date,
            slot,
            className: row.className,
            subject: row.subject,
          });
        }
      });
    });
  });

  return {
    complete: pending.length === 0,
    pending: pending,
  };
}

async function cdsSubmitFinalAssignments() {
  const pending = cdsCheckAllSlotsComplete();

  if (pending.length) {
    return SHOW_INFO_POPUP(
      `Final submission is not yet possible. The following examination assignments are pending:<br><br>
       ${pending
         .map((p) => `${p.date} | ${p.slot} | ${p.className} | ${p.subject}`)
         .join("<br>")}`,
    );
  }

  const completeAssignments = cdsEntries.map((e) => ({
    date: e.date,
    slot: e.slot,
    className: e.className,
    subject: e.subject,
    invigilators: [...cdsGetRowInvigilators(e)],
  }));

  SHOW_CONFIRMATION_POPUP(
    "All examination slots have invigilators assigned. Submit the complete invigilation schedule?",
    async () => {
      try {
        await CALL_API_WRITE_CF("SAVE_EXAM_DUTIES", {
          assignments: completeAssignments,
        });

        SHOW_SUCCESS_POPUP(
          "Final invigilation schedule submitted successfully.",
        );
      } catch (error) {
        console.error("Final invigilation submission error:", error);
        SHOW_ERROR_POPUP(
          "Unable to submit the final invigilation schedule. Please try again.",
        );
      }
    },
    CLOSE_CONFIRMATION_POPUP,
    "Submit Schedule",
    "Edit",
  );
}

/* =========================================================
   DISPLAY SAVED ASSIGNMENTS
========================================================= */

function cdsRenderDraftAssignments() {
  const box = document.getElementById("cdsSavedEntries");
  if (!box) return;

  if (!cdsEntries.length) {
    box.innerHTML = '<div class="cds-empty">No assignments saved yet.</div>';
    return;
  }

  const grouped = {};

  cdsEntries.forEach((e) => {
    const key = `${e.date}|||${e.slot}`;

    if (!grouped[key]) grouped[key] = [];

    grouped[key].push(e);
  });

  box.innerHTML = Object.entries(grouped)
    .sort((a, b) => {
      const [dateA, slotA] = a[0].split("|||");
      const [dateB, slotB] = b[0].split("|||");

      return (
        cdsParseDate(dateA) - cdsParseDate(dateB) || slotA.localeCompare(slotB)
      );
    })
    .map(([key, rows]) => {
      const [date, slot] = key.split("|||");

      return `
        <section class="cds-draft-group">
          <h4>${cdsEscape(cdsFormatDate(date))} | ${cdsEscape(slot)}</h4>

          ${rows
            .map(
              (e) => `
            <div class="cds-draft-row">
              <strong>${cdsEscape(e.className)}</strong>

              <span>
                ${cdsEscape(e.subject).replace(/\n/g, "<br>")}
              </span>

              <span>
                ${cdsGetRowInvigilators(e).map(cdsEscape).join(", ")}
              </span>
            </div>
          `,
            )
            .join("")}
        </section>
      `;
    })
    .join("");
}

/* =========================================================
   CLOSE UTILITY
========================================================= */

function cdsCloseCreateDatesheet() {
  SHOW_SPECIFIC_DIV("menuPopup");
}

function cdsUpdateFinalSubmitButton() {
  const button = document.getElementById("cdsFinalSubmitBtn");
  if (!button) return;

  const result = cdsCheckAllSlotsComplete();

  button.disabled = !result.complete;
}
