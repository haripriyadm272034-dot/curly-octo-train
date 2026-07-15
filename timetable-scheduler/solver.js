/**
 * solver.js
 * Core Scheduling Solver using Simulated Annealing / Local Search.
 * Handles hard constraints strictly and minimizes soft constraint violations.
 * Generates alternative schedules.
 */

const Solver = {
  // Generate list of dates between start and end date (inclusive)
  getDatesInRange: function (startDateStr, endDateStr) {
    const dates = [];
    let curr = new Date(startDateStr);
    const end = new Date(endDateStr);
    while (curr <= end) {
      dates.push(curr.toISOString().split('T')[0]);
      curr.setDate(curr.getDate() + 1);
    }
    return dates;
  },

  // Check if a date is Saturday or Sunday
  isWeekend: function (dateStr) {
    const day = new Date(dateStr).getDay();
    return {
      isSat: day === 6,
      isSun: day === 0
    };
  },

  // Core solve function
  solve: function (data, options = {}) {
    const { config, resources, depts, mapping } = data;
    const dates = this.getDatesInRange(config["Start Date"], config["End Date"]);
    const numIterations = options.iterations || 15000;

    const satOffDefault = config["Saturday Absent By Default"].toLowerCase() === 'yes';
    const sunOffDefault = config["Sunday Absent By Default"].toLowerCase() === 'yes';

    // 1. Preprocess constraints & mappings
    const resourceMap = {};
    resources.forEach(r => {
      const absentDates = new Set(r["Absent Dates"] ? String(r["Absent Dates"]).split(',').map(s => s.trim()) : []);
      resourceMap[r["Resource ID"]] = {
        id: r["Resource ID"],
        name: r["Resource Name"],
        minHours: Number(r["Min Work Hours"]),
        maxHours: Number(r["Max Work Hours"]),
        absentDates: absentDates,
        feasibleDepts: new Set(),
        deptMinDays: {},
        deptMaxDays: {}
      };
    });

    const deptMap = {};
    depts.forEach(d => {
      deptMap[d["Department ID"]] = {
        id: d["Department ID"],
        name: d["Department Name"],
        minHours: Number(d["Min Work Hours"]),
        maxHours: Number(d["Max Work Hours"]),
        hoursPerAssign: Number(d["Hours Per Assignment"])
      };
    });

    // Populate feasibility & department limits per resource
    mapping.forEach(m => {
      const rId = m["Resource ID"];
      const dId = m["Department ID"];
      const isFeasible = m["Is Feasible (Yes/No)"].toLowerCase() === 'yes';
      
      if (isFeasible && resourceMap[rId]) {
        resourceMap[rId].feasibleDepts.add(dId);
        resourceMap[rId].deptMinDays[dId] = Number(m["Min Days Present"]) || 0;
        resourceMap[rId].deptMaxDays[dId] = Number(m["Max Days Present"]) || 0;
      }
    });

    // Calculate availability matrix: availability[rId][date] = boolean
    const availability = {};
    resources.forEach(r => {
      const rId = r["Resource ID"];
      availability[rId] = {};
      dates.forEach(date => {
        const { isSat, isSun } = this.isWeekend(date);
        const isAbsent = 
          resourceMap[rId].absentDates.has(date) ||
          (isSat && satOffDefault) ||
          (isSun && sunOffDefault);
        availability[rId][date] = !isAbsent;
      });
    });

    // 2. Define Penalty/Cost Function
    // Calculates total penalty score of a given schedule state.
    // state: state[rId][date] = dId or null
    function evaluateSchedule(state) {
      let penalty = 0;
      const violations = [];

      // Calculate totals
      const resourceHours = {};
      const resourceDeptDays = {}; // resourceDeptDays[rId][dId] = count
      const deptHours = {};

      // Initialize
      resources.forEach(r => {
        resourceHours[r["Resource ID"]] = 0;
        resourceDeptDays[r["Resource ID"]] = {};
        depts.forEach(d => {
          resourceDeptDays[r["Resource ID"]][d["Department ID"]] = 0;
        });
      });
      depts.forEach(d => {
        deptHours[d["Department ID"]] = 0;
      });

      // Sum values from state
      for (const rId in state) {
        for (const date in state[rId]) {
          const dId = state[rId][date];
          if (dId) {
            const hrs = deptMap[dId].hoursPerAssign;
            resourceHours[rId] += hrs;
            deptHours[dId] += hrs;
            resourceDeptDays[rId][dId] = (resourceDeptDays[rId][dId] || 0) + 1;
          }
        }
      }

      // Check Resource hours constraints
      resources.forEach(r => {
        const rId = r["Resource ID"];
        const hours = resourceHours[rId];
        const spec = resourceMap[rId];
        if (hours < spec.minHours) {
          const diff = spec.minHours - hours;
          penalty += diff * 10;
          violations.push({
            type: "Resource Hours Min",
            message: `Resource "${spec.name}" worked ${hours} hrs, missing minimum of ${spec.minHours} hrs by ${diff} hrs.`
          });
        }
        if (hours > spec.maxHours) {
          const diff = hours - spec.maxHours;
          penalty += diff * 10;
          violations.push({
            type: "Resource Hours Max",
            message: `Resource "${spec.name}" worked ${hours} hrs, exceeding maximum of ${spec.maxHours} hrs by ${diff} hrs.`
          });
        }
      });

      // Check Department hours constraints
      depts.forEach(d => {
        const dId = d["Department ID"];
        const hours = deptHours[dId];
        const spec = deptMap[dId];
        if (hours < spec.minHours) {
          const diff = spec.minHours - hours;
          penalty += diff * 10;
          violations.push({
            type: "Department Hours Min",
            message: `Department "${spec.name}" received ${hours} hrs, missing minimum requirement of ${spec.minHours} hrs by ${diff} hrs.`
          });
        }
        if (hours > spec.maxHours) {
          const diff = hours - spec.maxHours;
          penalty += diff * 10;
          violations.push({
            type: "Department Hours Max",
            message: `Department "${spec.name}" received ${hours} hrs, exceeding maximum limit of ${spec.maxHours} hrs by ${diff} hrs.`
          });
        }
      });

      // Check Resource Department Day Limits
      for (const rId in resourceDeptDays) {
        const spec = resourceMap[rId];
        for (const dId in resourceDeptDays[rId]) {
          const days = resourceDeptDays[rId][dId];
          const minDays = spec.deptMinDays[dId] || 0;
          const maxDays = spec.deptMaxDays[dId] || 0;

          if (days > 0 && days < minDays) {
            const diff = minDays - days;
            penalty += diff * 20;
            violations.push({
              type: "Resource Dept Min Days",
              message: `Resource "${spec.name}" assigned to "${deptMap[dId].name}" for ${days} days, missing minimum of ${minDays} days by ${diff} days.`
            });
          }
          if (days > maxDays) {
            const diff = days - maxDays;
            penalty += diff * 20;
            violations.push({
              type: "Resource Dept Max Days",
              message: `Resource "${spec.name}" assigned to "${deptMap[dId].name}" for ${days} days, exceeding maximum of ${maxDays} days by ${diff} days.`
            });
          }
        }
      }

      return { penalty, violations };
    }

    // 3. Initialize State (Greedy/Random initial placement)
    // We only choose FEASIBLE options, respecting hard constraints strictly.
    function generateInitialState() {
      const state = {};
      resources.forEach(r => {
        const rId = r["Resource ID"];
        state[rId] = {};
        const allowed = Array.from(resourceMap[rId].feasibleDepts);
        
        dates.forEach(date => {
          if (!availability[rId][date] || allowed.length === 0) {
            state[rId][date] = null;
          } else {
            // Assign randomly or null (50% chance of Off to start with)
            if (Math.random() > 0.5) {
              state[rId][date] = allowed[Math.floor(Math.random() * allowed.length)];
            } else {
              state[rId][date] = null;
            }
          }
        });
      });
      return state;
    }

    // Copy state helper
    function cloneState(state) {
      const copy = {};
      for (const rId in state) {
        copy[rId] = { ...state[rId] };
      }
      return copy;
    }

    // Run optimization (Simulated Annealing)
    function runSearch() {
      let currentState = generateInitialState();
      let currentEval = evaluateSchedule(currentState);
      
      let bestState = cloneState(currentState);
      let bestEval = currentEval;

      let temp = 100.0;
      const coolingRate = 0.9995;

      for (let step = 0; step < numIterations; step++) {
        if (bestEval.penalty === 0) break; // Perfect schedule found!

        // Generate neighbor state
        const neighborState = cloneState(currentState);
        
        // Choose random resource and date
        const rId = resources[Math.floor(Math.random() * resources.length)]["Resource ID"];
        const date = dates[Math.floor(Math.random() * dates.length)];
        
        // If not available, cannot assign anyway
        if (!availability[rId][date]) continue;

        // Change assignment
        const allowed = Array.from(resourceMap[rId].feasibleDepts);
        const options = [null, ...allowed];
        const currentVal = neighborState[rId][date];
        
        // Pick a different option
        let newVal = currentVal;
        while (newVal === currentVal && options.length > 1) {
          newVal = options[Math.floor(Math.random() * options.length)];
        }

        neighborState[rId][date] = newVal;
        const neighborEval = evaluateSchedule(neighborState);

        // Acceptance probability
        const delta = neighborEval.penalty - currentEval.penalty;
        if (delta < 0 || Math.random() < Math.exp(-delta / temp)) {
          currentState = neighborState;
          currentEval = neighborEval;

          if (currentEval.penalty < bestEval.penalty) {
            bestState = cloneState(currentState);
            bestEval = currentEval;
          }
        }

        temp *= coolingRate;
      }

      return { state: bestState, eval: bestEval };
    }

    // Generate unique alternative schedules
    const results = [];
    const maxSchedules = options.maxSchedules || 3;

    for (let run = 0; run < maxSchedules * 3; run++) {
      const res = runSearch();
      
      // Check uniqueness of assignments
      const isUnique = !results.some(r => {
        return JSON.stringify(r.state) === JSON.stringify(res.state);
      });

      if (isUnique) {
        results.push(res);
      }

      // Sort by penalty (ascending)
      results.sort((a, b) => a.eval.penalty - b.eval.penalty);

      // Keep only top maxSchedules
      if (results.length > maxSchedules) {
        results.pop();
      }
    }

    return {
      schedules: results,
      dates: dates,
      resourceMap,
      deptMap
    };
  }
};
