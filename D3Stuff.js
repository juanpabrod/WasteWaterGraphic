// adds commas to numbers display
const fmt = d3.format(",");
// formats percentages as whole numbers
const pct = d3.format(".0%");
// ~s changes billions to G, .replace changes that to B
const shortNumber = n => d3.format("~s")(n).replace("G", "B");
// finds tip in the html file, used for tool tip
const tip = d3.select("#tip");

//country zoom stuff
//zoomCharts stores all the charts zoomed 
let zoomCharts = [];
//zoomedCountry stores specifically the country zoomed in on, starts null until country is selected
let zoomedCountry = null;
// Called when you click a country's bar or name. Clicking the zoomed country again
// zooms back out. Every country chart zooms to the same country.
function setZoom(country) {
  zoomedCountry = country === zoomedCountry ? null : country;
  zoomCharts.forEach(chart => chart.zoomTo(zoomedCountry));
  // when a country is zoomed in on, it will display a button to reset the chart, with text to help
  document.getElementById("reset-zoom").hidden = zoomedCountry === null;
  document.getElementById("zoom-note").textContent =
    zoomedCountry ? `Zoomed to ${zoomedCountry}. Click it again, or reset, to zoom out.`
                  : "Tip: click a country to zoom in on it.";
}

// stores the three treatment levels, that will be displayed from left to right
const LEVEL_ORDER = ["Primary", "Secondary", "Advanced"];

// positions levels from primary to advanced in bars
const levelRank = level => {
  const i = LEVEL_ORDER.indexOf(level);
  return i === -1 ? LEVEL_ORDER.length : i;
};
// Sorts [level, value] pairs into LEVEL_ORDER
const byLevelOrder = (a, b) => levelRank(a[0]) - levelRank(b[0]);

// gets colors for levels
const levelClass = level =>
  "level-" + (LEVEL_ORDER.includes(level) ? level.toLowerCase() : "other");

//treatment level
// Stores the specific level focused on, unless none are selected, which will then show all
let focusLevel = null;
// keeps track of all plant rows for reseting
let currentData = null;

// focuses chart based on which level button was pressed
function setFocus(level) {
  focusLevel = level === focusLevel ? null : level;
  document.querySelectorAll(".legend-btn").forEach(btn => {
    const on = btn.dataset.level === focusLevel;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on);
  });
  draw(currentData);
}

//loads data for use
if (typeof HYDROWASTE_CSV === "undefined") {
  //shows message if data missing
  document.querySelector("main").insertAdjacentHTML("beforeend",
    "<p>Could not find hydrowaste_data.js. Keep it in the same folder as this page.</p>");
} else {
  // store an array of data for each plant, converts string numeric values to integer values
  currentData = d3.csvParse(HYDROWASTE_CSV, d3.autoType);
  draw(currentData);
  // makes legend buttons pressable for action
  document.querySelectorAll(".legend-btn").forEach(btn =>
    btn.addEventListener("click", () => setFocus(btn.dataset.level)));
}

//draws bars based on 
//shows the level focused on, none selected shows all
function draw(data) {
  // clears charts for clean slate
  ["#chart1", "#chart2", "#chart3"].forEach(s => d3.select(s).selectAll("*").remove());
  // stores country zoomed in on for later
  const keepZoom = zoomedCountry;
  zoomedCountry = null;
  // gets zoom button
  document.getElementById("reset-zoom").onclick = () => setZoom(zoomedCountry);
  // chart titles will update based on level button selected
  const suffix = focusLevel ? ` (${focusLevel} only)` : "";
  document.getElementById("title1").textContent = "Number of plants by country" + suffix;
  document.getElementById("title2").textContent = "Population served by country" + suffix;
  // ranks all countrys for all levels for description tooltip
  const allByCountry = d3.rollups(data.filter(d => d.COUNTRY != null), v => v.length, d => d.COUNTRY)
    .sort((a, b) => d3.descending(a[1], b[1]));
  const allPopByCountry = d3.rollups(
      data.filter(d => d.COUNTRY != null && d.POP_SERVED > 0),
      v => d3.sum(v, d => d.POP_SERVED),
      d => d.COUNTRY)
    .sort((a, b) => d3.descending(a[1], b[1]));
  // details shown in tooltip
  const stats = buildCountryStats(data, allByCountry, allPopByCountry);
  // the rows the country charts are drawn from: every plant, or only plants at the focused level.
  const shown = focusLevel ? data.filter(d => d.LEVEL === focusLevel) : data;
  // Chart stuff
  // Chart 1: ranks country plant count by descending order
  const byCountry = d3.rollups(shown.filter(d => d.COUNTRY != null), v => v.length, d => d.COUNTRY)
    .sort((a, b) => d3.descending(a[1], b[1])); 
  // Chart 2: instead ranks by population served count in descending order
  const popByCountry = d3.rollups(
      shown.filter(d => d.COUNTRY != null && d.POP_SERVED > 0),
      v => d3.sum(v, d => d.POP_SERVED),
      d => d.COUNTRY)
    .sort((a, b) => d3.descending(a[1], b[1]));
  // Chart 3: shows the total amount of people affected by treatment level
  const byLevel = d3.rollups(
      data.filter(d => d.LEVEL != null && d.POP_SERVED > 0),
      v => d3.sum(v, d => d.POP_SERVED),
      d => d.LEVEL)
    .sort(byLevelOrder);
  // focused on the level selected if one is selected
  const inFocus = list => focusLevel ? list.filter(([level]) => level === focusLevel) : list;
  // splits charts 1 and 2 into treatment levels for stacked bars,stacks information based on the treatment level, helps with tool tip
  const chart1 = barChart("#chart1", byCountry, {
    horizontal: true, unit: "plants", stats,
    segmentsOf: country => inFocus(stats.get(country).plantsByLevel),
    barDetails: (country, level) => levelRows(stats.get(country), "plants", level)
  });
  const chart2 = barChart("#chart2", popByCountry, {
    horizontal: true, unit: "people", stats,
    segmentsOf: country => inFocus(stats.get(country).byLevel),
    barDetails: (country, level) => levelRows(stats.get(country), "pop", level)
  });
  // helps zoom in on country for both chart 1 and 2
  zoomCharts = [chart1, chart2];
  // added fade effect on treatment levels not selected when one is
  barChart("#chart3", byLevel, { horizontal: false, unit: "people", tickFormat: shortNumber, focusLevel });
  // reapplies zoom after selecting a treatment level to focus on, making sure its still selected
  const stillThere = keepZoom &&
    (byCountry.some(d => d[0] === keepZoom) || popByCountry.some(d => d[0] === keepZoom));
  setZoom(stillThere ? keepZoom : null);
}

// handling of tool tip information
function buildCountryStats(data, byCountry, popByCountry) {
  // ranks country in population treated and plant count
  const plantRank = new Map(byCountry.map((d, i) => [d[0], i + 1]));
  const popRank   = new Map(popByCountry.map((d, i) => [d[0], i + 1]));
  const stats = new Map();
  // splits country information into their own individual array
  d3.group(data.filter(d => d.COUNTRY != null), d => d.COUNTRY).forEach((rows, country) => {
    stats.set(country, {
      iso: rows[0].CNTRY_ISO,                              
      plants: rows.length,                                 
      plantRank: plantRank.get(country),
      pop: d3.sum(rows, d => d.POP_SERVED),                
      popRank: popRank.get(country),            
      //added discharge information, wasn't sure where else to add this :p           
      discharge: d3.sum(rows, d => d.WASTE_DIS),         
      // stores plant count per treatment level, else as not reported
      plantsByLevel: d3.rollups(rows, v => v.length, d => d.LEVEL ?? "Not reported")
        .sort(byLevelOrder),
      // stores population served at each treatment level
      byLevel: d3.rollups(
          rows.filter(d => d.LEVEL != null && d.POP_SERVED > 0),
          v => d3.sum(v, d => d.POP_SERVED),
          d => d.LEVEL)
        .sort(byLevelOrder)
    });
  });
  return stats;
}

// fills tooltip with information to be displayed
function showTip(event, title, rows) {
  //removes old tooltip information, clean slate
  tip.selectAll("*").remove();                       
  tip.append("strong").text(title);
  rows.forEach(r => {
    if (r.heading) {
      tip.append("div").attr("class", "sub").text(r.heading);
    } else {
      // left side has label, right side has the value stored, strong boldens the segment focused on
      const row = tip.append("div").attr("class", r[2] ? "row strong" : "row");
      row.append("span").text(r[0]);
      row.append("span").text(r[1]);
    }
  });
  tip.style("opacity", 1);
  moveTip(event);
}

// moves tooltip based on mouse position
function moveTip(event) {
  const box = tip.node().getBoundingClientRect();
  const x = Math.min(event.clientX + 14, window.innerWidth - box.width - 8);
  const y = Math.min(event.clientY + 14, window.innerHeight - box.height - 8);
  tip.style("left", x + "px").style("top", y + "px");
}

//hides tool tip
function hideTip() { tip.style("opacity", 0); }

// handles tooltip information based on bar segment hovered
function levelRows(s, kind, level) {
  const isPlants = kind === "plants";
  const list = isPlants ? s.plantsByLevel : s.byLevel;       
  const total = d3.sum(list, d => d[1]);                      
  const rows = [
    [isPlants ? "Total plants" : "Total population served", fmt(Math.round(total))],
    { heading: isPlants ? "Plants by treatment level" : "Population by treatment level" }
  ];
  list.forEach(([lvl, value]) =>
    rows.push([lvl, `${fmt(Math.round(value))} (${pct(value / total)})`, lvl === level]));
  return rows;
}

// tooltip information when hovering over the name specifically
function countryRows(s) {
  const rows = [
    ["Plants",            `${fmt(s.plants)} (rank #${s.plantRank})`],
    ["Population served", s.pop > 0 ? `${fmt(Math.round(s.pop))} (rank #${s.popRank})` : "no data"],
    // again, the discharge amount removed added for extra information
    ["Total discharge (m³/day)", fmt(Math.round(s.discharge * 100) / 100)]
  ];
  if (s.byLevel.length) {
    rows.push({ heading: "Population by treatment level" });
    s.byLevel.forEach(([level, pop]) => rows.push([level, fmt(Math.round(pop))]));
  }
  return rows;
}

// where most of the bar chart logic takes place
function barChart(sel, rows, { horizontal, unit, stats, segmentsOf, barDetails, tickFormat, focusLevel }) {
  //chart height
  const rowH = 16;  
  // check for making sure only the country charts can zoom
  const zoomable = horizontal && stats; 

  // Margins leave room for the axes and labels
  const m = { top: horizontal ? 30 : 10, right: 20, bottom: horizontal ? 30 : 40, left: horizontal ? 150 : 70 };
  // allows horizontal charts (1 and 2) to add height based on rows; vertical ones (3) are a fixed height
  const w = 880, h = horizontal ? m.top + m.bottom + rows.length * rowH : 300;

  // Create the <svg> element inside the chart's <div>
  const svg = d3.select(sel).append("svg")
    .attr("viewBox", [0, 0, w, h]).attr("width", w).attr("height", h)
    .attr("role", "img")
    .classed("zoomable", !!zoomable);   // CSS hook: pointer cursor on bars

  const labels = rows.map(d => d[0]);
  const max = d3.max(rows, d => d[1]);
  //for zooming out
  const totals = new Map(rows);        

  // scales data into pixel lengths
  const cat = d3.scaleBand().domain(labels).padding(0.2)
    .range(horizontal ? [m.top, h - m.bottom] : [m.left, w - m.right]);
  const val = d3.scaleLinear().domain([0, max]).nice()
    .range(horizontal ? [m.left, w - m.right] : [h - m.bottom, m.top]);
  //for zooming back out again
  const fullDomain = val.domain();       

  // labels are given either in tickformat or ~s format
  const valueFormat = tickFormat || d3.format("~s");

  // makes axis for current scale
  const makeAxis = side => {
    const axis = side(val).ticks(6).tickFormat(valueFormat);
    // Plant counts can't be fractions, so when zoomed far in, keep whole-number ticks only
    if (unit === "plants") axis.tickValues(val.ticks(6).filter(Number.isInteger));
    return axis;
  };

   // adds axis values across the bottom and lefthand side
  const valueAxisG = svg.append("g")
    .attr("transform", horizontal ? `translate(0,${h - m.bottom})` : `translate(${m.left},0)`);
  // adds axis values to the top for the taller charts
  const topAxisG = horizontal ? svg.append("g").attr("transform", `translate(0,${m.top})`) : null;

  // draws new axised for when zooming and focusing
  function drawValueAxes(animate) {
    const bottom = animate ? valueAxisG.transition().duration(600) : valueAxisG;
    bottom.call(makeAxis(horizontal ? d3.axisBottom : d3.axisLeft));
    if (topAxisG) {
      (animate ? topAxisG.transition().duration(600) : topAxisG).call(makeAxis(d3.axisTop));
    }
  }
  drawValueAxes(false);

  // Category axis (country or level names)
  const catAxis = svg.append("g")
    //allows for hovering styling to occur
    .attr("class", zoomable ? "country-axis" : null)
    .attr("transform", horizontal ? `translate(${m.left},0)` : `translate(0,${h - m.bottom})`)
    .call(horizontal ? d3.axisLeft(cat) : d3.axisBottom(cat));

  // makes the individual bar segments based on the country, level, value, and what spot it starts at
  const rects = rows.flatMap(([label, total]) => {
    // checks if the chart is split or not, only for chart 3 :p
    if (!segmentsOf) return [{ label, level: label, value: total, start: 0 }];
    // puts each segment after the other
    let start = 0;
    return segmentsOf(label).map(([level, value]) => {
      const r = { label, level, value, start };
      start += value;
      return r;
    });
  });

  // clips bars if they are larger than the zoomed in section
  const clipId = sel.replace("#", "") + "-clip";
  if (zoomable) {
    svg.append("clipPath").attr("id", clipId)
      .append("rect").attr("x", m.left).attr("y", 0)
      .attr("width", w - m.left - m.right).attr("height", h);
  }

  // sets rectangles size and length based on zoomed focus.
  const place = selection => selection
    .attr("x", d => horizontal ? val(d.start) : cat(d.label))
    .attr("y", d => horizontal ? cat(d.label) : val(d.value))
    .attr("width", d => horizontal ? val(d.start + d.value) - val(d.start) : cat.bandwidth())
    .attr("height", d => horizontal ? cat.bandwidth() : h - m.bottom - val(d.value));

  // draws the rectangles
  const bars = svg.append("g")
    .attr("clip-path", zoomable ? `url(#${clipId})` : null)
    .selectAll("rect").data(rects).join("rect")
    .attr("class", d => `bar ${levelClass(d.level)}`)
    .classed("dimmed", d => !!focusLevel && d.level !== focusLevel)
    // hovering on bar gives the segements values and boldens specific bar segment hovered by treatment level
    .on("mousemove", (event, d) => showTip(event, d.label,
      barDetails ? barDetails(d.label, d.level) : [[capitalise(unit), fmt(Math.round(d.value))]]))
    .on("mouseleave", hideTip);
  place(bars);

  // country chart action handling
  if (zoomable) {
    // clicking a bar zooms to its country
    bars.on("click", (event, d) => setZoom(d.label));
    // hovering a countries name give its details, clicking also zooms in on that country
    catAxis.selectAll(".tick text")
      // outilnes bars if hovered and gives tooltip information
      .on("mousemove", (event, country) => {
        const s = stats.get(country);
        if (s) showTip(event, `${country}${s.iso ? " (" + s.iso + ")" : ""}`, countryRows(s));
        d3.selectAll(".bar").classed("highlight", d => d.label === country);
      })
      //removes outline and tooltip
      .on("mouseleave", () => {
        hideTip();
        d3.selectAll(".bar").classed("highlight", false);
      })
      .on("click", (event, country) => setZoom(country));
  }

  // zooms chart based on selected country, all is none are selected
  function zoomTo(country) {
    const total = zoomable && country ? totals.get(country) : undefined;
    // focuses the bar at full length of the charts width
    const newMax = total ? total : fullDomain[1];
    val.domain(total ? [0, newMax] : fullDomain);
    // makes country name bold if selected
    catAxis.selectAll(".tick text").classed("selected", name => zoomable && name === country);
    // scales axises based on values focused on
    drawValueAxes(true);
    place(bars.transition().duration(600));
    // fades any bar no longer in complete focus
    bars.classed("clipped", d => total !== undefined && totals.get(d.label) > newMax);
    // zooms in on country focused on
    if (total) {
      const box = svg.node().parentNode;
      box.scrollTo({ top: cat(country) + cat.bandwidth() / 2 - box.clientHeight / 2, behavior: "smooth" });
    }
  }

  return { zoomTo };
}
// uppercases plant to Plant
function capitalise(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
