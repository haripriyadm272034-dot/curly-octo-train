/**
 * excel-handler.js
 * Handles downloading the Excel template and parsing/validating the uploaded file.
 * Uses SheetJS (XLSX).
 */

const ExcelHandler = {
  // Generate a multi-sheet template with sample data
  downloadTemplate: function () {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Settings
    const settingsData = [
      { "Parameter": "Start Date", "Value": "2026-08-01", "Description": "Start of plan period (YYYY-MM-DD)" },
      { "Parameter": "End Date", "Value": "2026-08-07", "Description": "End of plan period (YYYY-MM-DD)" },
      { "Parameter": "Saturday Absent By Default", "Value": "Yes", "Description": "Mark Saturday as absent for all resources by default (Yes/No)" },
      { "Parameter": "Sunday Absent By Default", "Value": "Yes", "Description": "Mark Sunday as absent for all resources by default (Yes/No)" }
    ];
    const wsSettings = XLSX.utils.json_to_sheet(settingsData);
    XLSX.utils.book_append_sheet(wb, wsSettings, "Settings");

    // Sheet 2: Resources
    const resourcesData = [
      {
        "Resource ID": "R_001",
        "Resource Name": "Dr. Alex Smith",
        "Min Work Hours": 24,
        "Max Work Hours": 48,
        "Absent Dates": "2026-08-03, 2026-08-04"
      },
      {
        "Resource ID": "R_002",
        "Resource Name": "Dr. Sarah Jones",
        "Min Work Hours": 16,
        "Max Work Hours": 40,
        "Absent Dates": ""
      }
    ];
    const wsResources = XLSX.utils.json_to_sheet(resourcesData);
    XLSX.utils.book_append_sheet(wb, wsResources, "Resources");

    // Sheet 3: Departments
    const deptsData = [
      {
        "Department ID": "D_ER",
        "Department Name": "Emergency Room",
        "Min Work Hours": 20,
        "Max Work Hours": 100,
        "Hours Per Assignment": 8
      },
      {
        "Department ID": "D_ICU",
        "Department Name": "Intensive Care",
        "Min Work Hours": 16,
        "Max Work Hours": 80,
        "Hours Per Assignment": 8
      }
    ];
    const wsDepts = XLSX.utils.json_to_sheet(deptsData);
    XLSX.utils.book_append_sheet(wb, wsDepts, "Departments");

    // Sheet 4: Resource Mapping
    const mappingData = [
      { "Resource ID": "R_001", "Department ID": "D_ER", "Is Feasible (Yes/No)": "Yes", "Min Days Present": 2, "Max Days Present": 5 },
      { "Resource ID": "R_001", "Department ID": "D_ICU", "Is Feasible (Yes/No)": "Yes", "Min Days Present": 1, "Max Days Present": 3 },
      { "Resource ID": "R_002", "Department ID": "D_ER", "Is Feasible (Yes/No)": "Yes", "Min Days Present": 1, "Max Days Present": 4 },
      { "Resource ID": "R_002", "Department ID": "D_ICU", "Is Feasible (Yes/No)": "No", "Min Days Present": 0, "Max Days Present": 0 }
    ];
    const wsMapping = XLSX.utils.json_to_sheet(mappingData);
    XLSX.utils.book_append_sheet(wb, wsMapping, "Resource Mapping");

    // Write file
    XLSX.writeFile(wb, "timetable_scheduler_template.xlsx");
  },

  // Parse and validate uploaded Excel file
  parseAndValidate: function (file, callback) {
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const errors = [];
        
        // 1. Check sheets existence
        const requiredSheets = ["Settings", "Resources", "Departments", "Resource Mapping"];
        requiredSheets.forEach(s => {
          if (!workbook.SheetNames.includes(s)) {
            errors.push(`Missing required sheet: "${s}"`);
          }
        });

        if (errors.length > 0) {
          return callback(errors, null);
        }

        // Helper to convert sheet to json with cell reference and checks
        const settings = XLSX.utils.sheet_to_json(workbook.Sheets["Settings"]);
        const resources = XLSX.utils.sheet_to_json(workbook.Sheets["Resources"]);
        const depts = XLSX.utils.sheet_to_json(workbook.Sheets["Departments"]);
        const mapping = XLSX.utils.sheet_to_json(workbook.Sheets["Resource Mapping"]);

        // 2. Parse Settings
        const config = {};
        const expectedSettingsKeys = ["Start Date", "End Date", "Saturday Absent By Default", "Sunday Absent By Default"];
        
        settings.forEach((row, index) => {
          const param = row["Parameter"];
          const val = row["Value"];
          if (expectedSettingsKeys.includes(param)) {
            config[param] = val;
          }
        });

        // Validate Settings
        expectedSettingsKeys.forEach(k => {
          if (!config[k]) {
            errors.push(`Sheet "Settings": Missing value for parameter "${k}".`);
          }
        });

        if (!errors.length) {
          // Check Date Formats
          const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
          if (!dateRegex.test(config["Start Date"])) {
            errors.push(`Sheet "Settings": "Start Date" must be in YYYY-MM-DD format (got "${config["Start Date"]}").`);
          }
          if (!dateRegex.test(config["End Date"])) {
            errors.push(`Sheet "Settings": "End Date" must be in YYYY-MM-DD format (got "${config["End Date"]}").`);
          }
          if (new Date(config["Start Date"]) > new Date(config["End Date"])) {
            errors.push(`Sheet "Settings": "Start Date" cannot be after "End Date".`);
          }
          
          const yesNoRegex = /^(Yes|No)$/i;
          if (!yesNoRegex.test(config["Saturday Absent By Default"])) {
            errors.push(`Sheet "Settings": "Saturday Absent By Default" must be "Yes" or "No".`);
          }
          if (!yesNoRegex.test(config["Sunday Absent By Default"])) {
            errors.push(`Sheet "Settings": "Sunday Absent By Default" must be "Yes" or "No".`);
          }
        }

        // 3. Validate Resources
        const resourceIds = new Set();
        resources.forEach((row, index) => {
          const rowNum = index + 2; // 1-based, plus header row
          const id = row["Resource ID"];
          const name = row["Resource Name"];
          const minH = Number(row["Min Work Hours"]);
          const maxH = Number(row["Max Work Hours"]);
          const absentDates = row["Absent Dates"] ? String(row["Absent Dates"]).split(',').map(s => s.trim()) : [];

          if (!id) {
            errors.push(`Sheet "Resources", Row ${rowNum}: "Resource ID" is required.`);
          } else {
            if (resourceIds.has(id)) {
              errors.push(`Sheet "Resources", Row ${rowNum}: Duplicate "Resource ID" found ("${id}").`);
            }
            resourceIds.add(id);
          }

          if (!name) {
            errors.push(`Sheet "Resources", Row ${rowNum}: "Resource Name" is required.`);
          }

          if (isNaN(minH) || minH < 0) {
            errors.push(`Sheet "Resources", Row ${rowNum}: "Min Work Hours" must be a non-negative number.`);
          }
          if (isNaN(maxH) || maxH < 0) {
            errors.push(`Sheet "Resources", Row ${rowNum}: "Max Work Hours" must be a non-negative number.`);
          }
          if (!isNaN(minH) && !isNaN(maxH) && minH > maxH) {
            errors.push(`Sheet "Resources", Row ${rowNum}: "Min Work Hours" cannot exceed "Max Work Hours".`);
          }

          absentDates.forEach(dateStr => {
            if (dateStr && !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
              errors.push(`Sheet "Resources", Row ${rowNum}: Absent Date "${dateStr}" must be in YYYY-MM-DD format.`);
            }
          });
        });

        // 4. Validate Departments
        const deptIds = new Set();
        depts.forEach((row, index) => {
          const rowNum = index + 2;
          const id = row["Department ID"];
          const name = row["Department Name"];
          const minH = Number(row["Min Work Hours"]);
          const maxH = Number(row["Max Work Hours"]);
          const hPerAssign = Number(row["Hours Per Assignment"]);

          if (!id) {
            errors.push(`Sheet "Departments", Row ${rowNum}: "Department ID" is required.`);
          } else {
            if (deptIds.has(id)) {
              errors.push(`Sheet "Departments", Row ${rowNum}: Duplicate "Department ID" found ("${id}").`);
            }
            deptIds.add(id);
          }

          if (!name) {
            errors.push(`Sheet "Departments", Row ${rowNum}: "Department Name" is required.`);
          }

          if (isNaN(minH) || minH < 0) {
            errors.push(`Sheet "Departments", Row ${rowNum}: "Min Work Hours" must be a non-negative number.`);
          }
          if (isNaN(maxH) || maxH < 0) {
            errors.push(`Sheet "Departments", Row ${rowNum}: "Max Work Hours" must be a non-negative number.`);
          }
          if (!isNaN(minH) && !isNaN(maxH) && minH > maxH) {
            errors.push(`Sheet "Departments", Row ${rowNum}: "Min Work Hours" cannot exceed "Max Work Hours".`);
          }

          if (isNaN(hPerAssign) || hPerAssign <= 0) {
            errors.push(`Sheet "Departments", Row ${rowNum}: "Hours Per Assignment" must be a number greater than 0.`);
          }
        });

        // 5. Validate Resource Mapping
        const mappingKeys = new Set();
        mapping.forEach((row, index) => {
          const rowNum = index + 2;
          const rId = row["Resource ID"];
          const dId = row["Department ID"];
          const isFeasible = row["Is Feasible (Yes/No)"];
          const minD = Number(row["Min Days Present"]);
          const maxD = Number(row["Max Days Present"]);

          if (!rId || !resourceIds.has(rId)) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: "Resource ID" "${rId}" does not exist in Resources sheet.`);
          }
          if (!dId || !deptIds.has(dId)) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: "Department ID" "${dId}" does not exist in Departments sheet.`);
          }

          const mappingKey = `${rId}::${dId}`;
          if (mappingKeys.has(mappingKey)) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: Duplicate mapping for Resource "${rId}" and Department "${dId}".`);
          }
          mappingKeys.add(mappingKey);

          if (!/^(Yes|No)$/i.test(isFeasible)) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: "Is Feasible (Yes/No)" must be "Yes" or "No".`);
          }

          if (isNaN(minD) || minD < 0) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: "Min Days Present" must be a non-negative number.`);
          }
          if (isNaN(maxD) || maxD < 0) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: "Max Days Present" must be a non-negative number.`);
          }
          if (!isNaN(minD) && !isNaN(maxD) && minD > maxD) {
            errors.push(`Sheet "Resource Mapping", Row ${rowNum}: "Min Days Present" cannot exceed "Max Days Present".`);
          }
        });

        if (errors.length > 0) {
          callback(errors, null);
        } else {
          callback(null, {
            config,
            resources,
            depts,
            mapping
          });
        }
      } catch (err) {
        callback([`Failed to read the Excel file structure: ${err.message}`], null);
      }
    };
    reader.readAsArrayBuffer(file);
  }
};
