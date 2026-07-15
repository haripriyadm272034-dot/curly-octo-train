/**
 * app.js
 * Controls application state, binds UI events, and renders elements.
 */

document.addEventListener('DOMContentLoaded', () => {
  let loadedData = null;
  let solvedResult = null;
  let currentScheduleIndex = 0;

  // DOM Elements
  const downloadTemplateBtn = document.getElementById('download-template');
  const fileInput = document.getElementById('excel-file');
  const uploadButton = document.getElementById('upload-btn');
  const errorAlert = document.getElementById('error-alert');
  const errorList = document.getElementById('error-list');
  const successAlert = document.getElementById('success-alert');
  const infoSummary = document.getElementById('info-summary');
  const howToUseBtn = document.getElementById('how-to-use-btn');
  const howToUseModal = document.getElementById('how-to-use-modal');
  const closeModalBtn = document.getElementById('close-modal');

  // Stats Card Elements
  const statResources = document.getElementById('stat-resources');
  const statDepts = document.getElementById('stat-depts');
  const statDays = document.getElementById('stat-days');

  // Results Section Elements
  const resultsCard = document.getElementById('results-card');
  const loadingOverlay = document.getElementById('loading-overlay');
  const scheduleSelect = document.getElementById('schedule-select');
  const timetableContainer = document.getElementById('timetable-container');
  const violationsContainer = document.getElementById('violations-container');
  const violationsList = document.getElementById('violations-list');
  const violationsTitle = document.getElementById('violations-title');

  // Modal Controls
  howToUseBtn.addEventListener('click', () => {
    howToUseModal.style.display = 'flex';
  });

  const closeModal = () => {
    howToUseModal.style.display = 'none';
  };
  closeModalBtn.addEventListener('click', closeModal);
  howToUseModal.addEventListener('click', (e) => {
    if (e.target === howToUseModal) closeModal();
  });

  // Download Template
  downloadTemplateBtn.addEventListener('click', () => {
    ExcelHandler.downloadTemplate();
  });

  // Handle file uploads
  fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Reset UI state
    errorAlert.style.display = 'none';
    successAlert.style.display = 'none';
    resultsCard.style.display = 'none';
    errorList.innerHTML = '';
    
    // Show loading state
    loadingOverlay.style.display = 'flex';

    setTimeout(() => {
      ExcelHandler.parseAndValidate(file, (errors, data) => {
        loadingOverlay.style.display = 'none';
        
        if (errors) {
          errorList.innerHTML = errors.map(err => `<li>${err}</li>`).join('');
          errorAlert.style.display = 'flex';
          fileInput.value = ''; // Reset file input
          return;
        }

        loadedData = data;
        successAlert.textContent = `Successfully loaded template with ${data.resources.length} resources and ${data.depts.length} departments.`;
        successAlert.style.display = 'block';

        // Render Summary Stats
        statResources.textContent = data.resources.length;
        statDepts.textContent = data.depts.length;
        
        const dates = Solver.getDatesInRange(data.config["Start Date"], data.config["End Date"]);
        statDays.textContent = dates.length;
        infoSummary.style.display = 'grid';

        // Trigger Scheduler Solver
        runScheduler();
      });
    }, 600);
  });

  // Run Solver Engine
  function runScheduler() {
    if (!loadedData) return;

    loadingOverlay.style.display = 'flex';
    resultsCard.style.display = 'block';

    setTimeout(() => {
      solvedResult = Solver.solve(loadedData, { maxSchedules: 3, iterations: 20000 });
      loadingOverlay.style.display = 'none';

      // Populate Option Selector
      scheduleSelect.innerHTML = '';
      solvedResult.schedules.forEach((sched, index) => {
        const option = document.createElement('option');
        option.value = index;
        const penalty = sched.eval.penalty;
        const statusText = penalty === 0 ? "Perfect Schedule" : `Feasible (${sched.eval.violations.length} Violations)`;
        option.textContent = `Schedule Option ${index + 1} — ${statusText}`;
        scheduleSelect.appendChild(option);
      });

      currentScheduleIndex = 0;
      renderActiveSchedule();
    }, 500);
  }

  // Handle option changes
  scheduleSelect.addEventListener('change', (e) => {
    currentScheduleIndex = parseInt(e.target.value);
    renderActiveSchedule();
  });

  // Render active schedule Option
  function renderActiveSchedule() {
    if (!solvedResult || !solvedResult.schedules[currentScheduleIndex]) return;

    const currentSched = solvedResult.schedules[currentScheduleIndex];
    const { state, eval: evaluation } = currentSched;
    const { dates, resourceMap, deptMap } = solvedResult;

    // 1. Render Table
    let tableHtml = `<table>
      <thead>
        <tr>
          <th>Resource Name</th>`;
    
    // Table Headers (Dates)
    dates.forEach(date => {
      const parts = date.split('-');
      const formattedDate = `${parts[1]}/${parts[2]}`; // MM/DD
      const dateObj = new Date(date);
      const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
      tableHtml += `<th>${formattedDate}<br><span style="font-size: 0.75rem; color: var(--text-secondary);">${dayName}</span></th>`;
    });
    tableHtml += `<th>Total Hours</th></tr></thead><tbody>`;

    // Table Rows (Resources)
    for (const rId in state) {
      const rName = resourceMap[rId].name;
      tableHtml += `<tr><td><strong>${rName}</strong></td>`;
      
      let totalHrs = 0;
      dates.forEach(date => {
        const dId = state[rId][date];
        if (dId) {
          const dept = deptMap[dId];
          const hrs = dept.hoursPerAssign;
          totalHrs += hrs;
          tableHtml += `<td>
            <span class="badge" style="background-color: rgba(99, 102, 241, 0.15); border-color: var(--accent-primary); color: white;">
              ${dept.name} (${hrs}h)
            </span>
          </td>`;
        } else {
          tableHtml += `<td><span style="color: var(--text-muted); font-style: italic;">Off</span></td>`;
        }
      });

      tableHtml += `<td><strong>${totalHrs} hrs</strong></td></tr>`;
    }
    tableHtml += `</tbody></table>`;
    timetableContainer.innerHTML = tableHtml;

    // 2. Render Violations list
    violationsList.innerHTML = '';
    if (evaluation.violations.length === 0) {
      violationsContainer.style.borderColor = 'var(--accent-success)';
      violationsTitle.innerHTML = `<span style="color: var(--accent-success);">✔ Perfect Schedule (No violations detected)</span>`;
    } else {
      violationsContainer.style.borderColor = 'var(--accent-warning)';
      violationsTitle.innerHTML = `<span style="color: var(--accent-warning);">⚠ Schedule contains ${evaluation.violations.length} soft constraint violation(s)</span>`;
      evaluation.violations.forEach(v => {
        const li = document.createElement('li');
        li.textContent = v.message;
        violationsList.appendChild(li);
      });
    }
  }
});
