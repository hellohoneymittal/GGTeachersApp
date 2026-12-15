/* Create Exam Datesheet - Invigilation Assignment Utility
 * APIs:
 * GET_ALL_CLASS_TIMETABLE - teacher list and timetable
 * GET_DATESHEET           - examination schedule
 * GET_EXAM_DUTIES         - fetch saved invigilation assignments
 * SAVE_EXAM_DUTIES        - save/update invigilation assignments
 *
 * Slots sharing the same starting time are displayed/filled together.
 * Each class assignment retains its original slot in saved output.
 * Class rows follow the global CLASS_LIST order.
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
    const result = await CALL_API_CF("GET_EXAM_INVIGILATION_DATA", {});

    if (!result?.status || !result.data || result.data.status === false) {
      throw new Error(
        result?.data?.message || "Unable to fetch invigilation data.",
      );
    }

    const data = result.data;

    // Timetable and teachers
    const timetableData = data.timetable.data || data.timetable;

    if (!timetableData?.output) {
      throw new Error("Unable to fetch the class timetable.");
    }

    cdsTimetableData = timetableData.output || {};

    cdsTeacherList = Array.isArray(timetableData.teacherList)
      ? timetableData.teacherList
      : [];

    // Datesheet
    cdsExamSchedule = cdsGetDatesheetOutput(
      data.datesheet.data || data.datesheet,
    );

    // Previously saved duties
    const dutiesData = data.duties.data || data.duties;

    const savedAssignments = Array.isArray(dutiesData.assignments)
      ? dutiesData.assignments
      : [];

    cdsEntries = savedAssignments.map((e, index) => ({
      id: `saved_${index}_${e.date}_${e.slot}_${e.className}`,
      date: e.date,
      slot: e.slot,
      className: e.className,
      subject: e.subject,
      invigilators: cdsGetEntryInvigilators(e),
    }));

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

    SHOW_SPECIFIC_DIV("createExamDatesheetPopup");
  } catch (error) {
    console.error("Create datesheet error:", error);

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

// Extract the starting time of a slot.
// Example: "07:30 - 08:25" returns "07:30".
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
      // Existing rule: Exclude all Keshava classes.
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

  // Sort classes using the preferred order in CLASS_LIST.
  Object.values(cdsSlotsByDate).forEach((slotMap) => {
    Object.values(slotMap).forEach((rows) => {
      rows.sort((a, b) => {
        const indexA = CLASS_LIST.indexOf(a.className);
        const indexB = CLASS_LIST.indexOf(b.className);

        const orderA = indexA === -1 ? Infinity : indexA;
        const orderB = indexB === -1 ? Infinity : indexB;

        return orderA - orderB;
      });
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
  const slots = Object.keys(cdsSlotsByDate[cdsCurrentDate] || {});

  // Group slots by starting time.
  const groupedSlots = {};

  slots.forEach((slot) => {
    const startTime = cdsGetSlotStart(slot);

    if (!groupedSlots[startTime]) {
      groupedSlots[startTime] = [];
    }

    groupedSlots[startTime].push(slot);
  });

  // One dropdown option per starting time.
  const options = Object.entries(groupedSlots)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([startTime, originalSlots]) => ({
      value: startTime,
      label: originalSlots.sort().join(", "),
    }));

  cdsFillSelectElement("cdsSlot", options, "Select Time Slot");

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

  const currentStartTime = cdsGetSlotStart(row.slot || cdsCurrentSlot);

  const sameDateEntries = cdsEntries.filter(
    (e) =>
      e.date === cdsCurrentDate &&
      e.id !== row.id &&
      cdsGetRowInvigilators(e).includes(teacher),
  );

  const assignedToAnotherCurrentRow = cdsCurrentRows.some(
    (r) => r.id !== row.id && cdsGetRowInvigilators(r).includes(teacher),
  );

  // Same starting time means the teacher is already occupied.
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

  // Get every slot on this date having the same starting time.
  const selectedStartTime = cdsGetSlotStart(cdsCurrentSlot);

  const scheduleRows = Object.entries(cdsSlotsByDate[cdsCurrentDate] || {})
    .filter(([slot]) => cdsGetSlotStart(slot) === selectedStartTime)
    .flatMap(([slot, rows]) => rows.map((r) => ({ ...r, slot })));

  // Apply the preferred CLASS_LIST order.
  cdsCurrentRows = cdsSortRowsByClassOrder(scheduleRows).map((r, index) => {
    const existing = cdsEntries.find(
      (e) =>
        e.date === cdsCurrentDate &&
        e.slot === r.slot &&
        e.className === r.className &&
        e.subject === r.subject,
    );

    return {
      id:
        existing?.id ||
        `cds_${index}_${cdsCurrentDate}_${r.slot}_${r.className}`,
      slot: r.slot,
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
          <div class="cds-class-name">
            ${cdsEscape(row.className)}
            <small>${cdsEscape(row.slot)}</small>
          </div>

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
  const currentStartTime = cdsGetSlotStart(cdsCurrentSlot);

  // Replace all saved drafts for this date and starting-time group.
  cdsEntries = cdsEntries.filter(
    (e) =>
      !(
        e.date === cdsCurrentDate &&
        cdsGetSlotStart(e.slot) === currentStartTime
      ),
  );

  // Keep each row's original slot as a separate assignment record.
  cdsCurrentRows.forEach((row) => {
    cdsEntries.push({
      id: row.id,
      date: cdsCurrentDate,
      slot: row.slot,
      className: row.className,
      subject: row.subject,
      invigilators: [...cdsGetRowInvigilators(row)],
    });
  });

  cdsRenderDraftAssignments();
  cdsRefreshCurrentSlotTeacherLists();
  cdsUpdateFinalSubmitButton();

  SHOW_SUCCESS_POPUP(
    "Draft assignments saved. Final submission will be available after all examination slots are completed.",
  );
}

/* =========================================================
   CHECK ALL SLOTS
========================================================= */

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

/* =========================================================
   FINAL SUBMISSION
========================================================= */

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

  // Every original class and slot remains a separate output record.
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
          homePageClick,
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

function cdsRenderTeacherAssignmentSummary() {
  const teacherCounts = {};

  // Include every teacher, even those with zero assignments.
  cdsTeacherList.forEach((teacher) => {
    teacherCounts[teacher] = 0;
  });

  // Count assignments.
  cdsEntries.forEach((entry) => {
    const teachers = [...new Set(cdsGetEntryInvigilators(entry))];

    teachers.forEach((teacher) => {
      if (!teacher) return;

      teacherCounts[teacher] = (teacherCounts[teacher] || 0) + 1;
    });
  });

  const teachers = Object.entries(teacherCounts).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

  if (!teachers.length) {
    return `
      <div class="cds-teacher-summary">
        <h3>Teacher-wise Assignment Summary</h3>
        <p>No assignments available.</p>
      </div>
    `;
  }

  const totalAssignments = teachers.reduce(
    (total, [, count]) => total + count,
    0,
  );

  return `
    <div class="cds-teacher-summary">
      <h3>Teacher-wise Assignment Summary</h3>

      <table class="cds-summary-table">
        <thead>
          <tr>
            <th>Teacher</th>
            <th>No. of Assignments</th>
          </tr>
        </thead>

        <tbody>
          ${teachers
            .map(
              ([teacher, count]) => `
            <tr>
              <td>${cdsEscape(teacher)}</td>
              <td>${count}</td>
            </tr>
          `,
            )
            .join("")}
        </tbody>

        <tfoot>
          <tr>
            <th>Total</th>
            <th>${totalAssignments}</th>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

function cdsRenderDraftAssignments() {
  const teacherSummaryHTML = cdsRenderTeacherAssignmentSummary();
  const box = document.getElementById("cdsSavedEntries");
  if (!box) return;

  if (!cdsEntries.length) {
    box.innerHTML = `
      ${teacherSummaryHTML}
      <div class="cds-empty">No assignments saved yet.</div>
    `;
    return;
  }

  const grouped = {};

  cdsEntries.forEach((e) => {
    const key = `${e.date}|||${e.slot}`;

    if (!grouped[key]) grouped[key] = [];

    grouped[key].push(e);
  });

  const draftHTML = Object.entries(grouped)
    .sort((a, b) => {
      const [dateA, slotA] = a[0].split("|||");
      const [dateB, slotB] = b[0].split("|||");

      return (
        cdsParseDate(dateA) - cdsParseDate(dateB) || slotA.localeCompare(slotB)
      );
    })
    .map(([key, rows]) => {
      const [date, slot] = key.split("|||");

      // Keep class order in the saved assignments display too.
      const sortedRows = cdsSortRowsByClassOrder(rows);

      return `
        <section class="cds-draft-group">
          <h4>${cdsEscape(cdsFormatDate(date))} | ${cdsEscape(slot)}</h4>

          ${sortedRows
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

  box.innerHTML = `
    ${teacherSummaryHTML}
    ${draftHTML}
  `;
}

/* =========================================================
   CLOSE UTILITY
========================================================= */

function cdsCloseCreateDatesheet() {
  SHOW_CONFIRMATION_POPUP(
    "Do you want to quit without submitting the changes?",
    () => {
      SHOW_SPECIFIC_DIV("menuPopup");
    },
  );
}

/* =========================================================
   FINAL SUBMIT BUTTON
========================================================= */

function cdsUpdateFinalSubmitButton() {
  const button = document.getElementById("cdsFinalSubmitBtn");
  if (!button) return;

  const result = cdsCheckAllSlotsComplete();

  button.disabled = !result.complete;
}

/* =========================================================
   SAVED ENTRY HELPERS
========================================================= */

function cdsGetEntryInvigilators(entry) {
  if (Array.isArray(entry.invigilators)) {
    return entry.invigilators.filter(Boolean);
  }

  if (typeof entry.invigilators === "string") {
    return entry.invigilators
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter(Boolean);
  }

  if (entry.teacher) return [entry.teacher];
  if (entry.invigilator) return [entry.invigilator];

  return [];
}

/* =========================================================
   CLASS ORDER
========================================================= */

function cdsSortRowsByClassOrder(rows) {
  return [...rows].sort((a, b) => {
    const indexA = CLASS_LIST.indexOf(a.className);
    const indexB = CLASS_LIST.indexOf(b.className);

    const orderA = indexA === -1 ? Infinity : indexA;
    const orderB = indexB === -1 ? Infinity : indexB;

    return orderA - orderB;
  });
}
