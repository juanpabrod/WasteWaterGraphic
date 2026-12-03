// =======================================================================
// app.js - draws the "Water waste" charts with d3.
// =======================================================================

// Formats numbers with thousands separators, e.g. 1234567 -> "1,234,567"
const fmt = d3.format(",");
// Formats a fraction as a whole-number percentage, e.g. 0.59 -> "59%"
const pct = d3.format(".0%");

// Short axis labels like 500M or 2B. d3's "~s" format uses SI prefixes, which write
// billions as "G" (giga), so we swap that for the more familiar "B".
const shortNumber = n => d3.format("~s")(n).replace("G", "B");

// The floating tooltip <div id="tip"> from the HTML page
const tip = d3.select("#tip");

// ---- Zoom state ------------------------------------------------------
// The country charts that take part in zooming (filled in by draw()), and the
// country currently zoomed to (null = not zoomed).
let zoomCharts = [];
let zoomedCountry = null;

// Called when you click a country's bar or name. Clicking the zoomed country again
// zooms back out. Every country chart zooms to the same country.
function setZoom(country) {
  zoomedCountry = country === zoomedCountry ? null : country;
  zoomCharts.forEach(chart => chart.zoomTo(zoomedCountry));

  // Show or hide the "Reset zoom" button and its note
  document.getElementById("reset-zoom").hidden = zoomedCountry === null;
  document.getElementById("zoom-note").textContent =
    zoomedCountry ? `Zoomed to ${zoomedCountry}. Click it again, or reset, to zoom out.`
                  : "Tip: click a country to zoom in on it.";
}

// ---- Treatment levels --------------------------------------------------
// The order bar segments are stacked in (left to right) and listed in tooltips.
const LEVEL_ORDER = ["Primary", "Secondary", "Advanced"];

// Position of a level in LEVEL_ORDER; unknown levels go last
const levelRank = level => {
  const i = LEVEL_ORDER.indexOf(level);
  return i === -1 ? LEVEL_ORDER.length : i;
};
// Sorts [level, value] pairs into LEVEL_ORDER
const byLevelOrder = (a, b) => levelRank(a[0]) - levelRank(b[0]);

// CSS class that gives a segment its colour (colours are defined in styles.css)
const levelClass = level =>
  "level-" + (LEVEL_ORDER.includes(level) ? level.toLowerCase() : "other");

// ---- Load data -------------------------------------------------------
// hydrowaste_data.js (same folder as this page) defines HYDROWASTE_CSV,
// a string holding the whole CSV. Script tags can load local files, so
// this works when you double-click the page.
if (typeof HYDROWASTE_CSV === "undefined") {
  // Data file missing: show a message instead of a blank page
  document.querySelector("main").insertAdjacentHTML("beforeend",
    "<p>Could not find hydrowaste_data.js. Keep it in the same folder as this page.</p>");
} else {
  // Turn the CSV text into an array of objects, one per plant.
  // d3.autoType converts numeric text to numbers and empty cells to null.
  draw(d3.csvParse(HYDROWASTE_CSV, d3.autoType));
}

// ---- Draw all three charts -------------------------------------------
function draw(data) {
  // Clear any previous drawing so this function is safe to call again
  ["#chart1", "#chart2", "#chart3"].forEach(s => d3.select(s).selectAll("*").remove());
  zoomedCountry = null;

  // The "Reset zoom" button zooms back out (setZoom toggles off the current country)
  document.getElementById("reset-zoom").onclick = () => setZoom(zoomedCountry);

  // Chart 1: every country, by plant count.
  // d3.rollups groups rows by country and returns [[country, count], ...]
  const byCountry = d3.rollups(data.filter(d => d.COUNTRY != null), v => v.length, d => d.COUNTRY)
    .sort((a, b) => d3.descending(a[1], b[1]));   // biggest first

  // Chart 2: every country, by total population served (ignores rows with no population)
  const popByCountry = d3.rollups(
      data.filter(d => d.COUNTRY != null && d.POP_SERVED > 0),
      v => d3.sum(v, d => d.POP_SERVED),
      d => d.COUNTRY)
    .sort((a, b) => d3.descending(a[1], b[1]));

  // Chart 3: total population served by treatment level
  const byLevel = d3.rollups(
      data.filter(d => d.LEVEL != null && d.POP_SERVED > 0),
      v => d3.sum(v, d => d.POP_SERVED),
      d => d.LEVEL)
    .sort(byLevelOrder);

  // Details shown in tooltips (see buildCountryStats below)
  const stats = buildCountryStats(data, byCountry, popByCountry);

  // Charts 1 and 2 are stacked: each country's bar is split into treatment levels.
  //   segmentsOf(country) -> [[level, value], ...] in stacking order
  //   barDetails(country, level) -> tooltip rows when hovering that segment
  const chart1 = barChart("#chart1", byCountry, {
    horizontal: true, unit: "plants", stats,
    segmentsOf: country => stats.get(country).plantsByLevel,
    barDetails: (country, level) => levelRows(stats.get(country), "plants", level)
  });
  const chart2 = barChart("#chart2", popByCountry, {
    horizontal: true, unit: "people", stats,
    segmentsOf: country => stats.get(country).byLevel,
    barDetails: (country, level) => levelRows(stats.get(country), "pop", level)
  });
  // Charts 1 and 2 zoom together when you click a country
  zoomCharts = [chart1, chart2];

  // Chart 3 is not split: each bar already IS one treatment level
  barChart("#chart3", byLevel, { horizontal: false, unit: "people", tickFormat: shortNumber });
}

// ---- Per-country details for the tooltips ------------------------------
// Returns a Map: country name -> an object of facts about that country.
function buildCountryStats(data, byCountry, popByCountry) {
  // Rank = position in the sorted lists above (1 = largest)
  const plantRank = new Map(byCountry.map((d, i) => [d[0], i + 1]));
  const popRank   = new Map(popByCountry.map((d, i) => [d[0], i + 1]));

  const stats = new Map();

  // d3.group splits all rows into one array per country
  d3.group(data.filter(d => d.COUNTRY != null), d => d.COUNTRY).forEach((rows, country) => {
    stats.set(country, {
      iso: rows[0].CNTRY_ISO,                              // e.g. "CIV"
      plants: rows.length,                                 // number of plants
      plantRank: plantRank.get(country),
      pop: d3.sum(rows, d => d.POP_SERVED),                // total population served
      popRank: popRank.get(country),                       // undefined if no population data
      discharge: d3.sum(rows, d => d.WASTE_DIS),           // summed WASTE_DIS column
      // Number of plants at each treatment level, in LEVEL_ORDER (chart 1's segments).
      // Plants with no level recorded are grouped under "Not reported".
      plantsByLevel: d3.rollups(rows, v => v.length, d => d.LEVEL ?? "Not reported")
        .sort(byLevelOrder),
      // Population served at each treatment level, in LEVEL_ORDER (chart 2's segments)
      byLevel: d3.rollups(
          rows.filter(d => d.LEVEL != null && d.POP_SERVED > 0),
          v => d3.sum(v, d => d.POP_SERVED),
          d => d.LEVEL)
        .sort(byLevelOrder)
    });
  });
  return stats;
}

// ---- Tooltip helpers -------------------------------------------------
// Fills the tooltip with a title and rows, then shows it. A row is either
//   [label, value]        a normal row,
//   [label, value, true]  a row shown in bold (the segment you are hovering), or
//   { heading: "..." }    a small section heading.
// Built with .text() rather than HTML strings so odd characters in the data are safe.
function showTip(event, title, rows) {
  tip.selectAll("*").remove();                       // empty the old content
  tip.append("strong").text(title);
  rows.forEach(r => {
    if (r.heading) {
      tip.append("div").attr("class", "sub").text(r.heading);
    } else {
      // A label on the left, value on the right; "strong" makes the row bold
      const row = tip.append("div").attr("class", r[2] ? "row strong" : "row");
      row.append("span").text(r[0]);
      row.append("span").text(r[1]);
    }
  });
  tip.style("opacity", 1);
  moveTip(event);
}

// Positions the tooltip next to the mouse, nudging it back on-screen if needed
function moveTip(event) {
  const box = tip.node().getBoundingClientRect();
  const x = Math.min(event.clientX + 14, window.innerWidth - box.width - 8);
  const y = Math.min(event.clientY + 14, window.innerHeight - box.height - 8);
  tip.style("left", x + "px").style("top", y + "px");
}

function hideTip() { tip.style("opacity", 0); }

// Tooltip rows for hovering a bar SEGMENT in chart 1 or 2.
//   kind:  "plants" (chart 1) or "pop" (chart 2)
//   level: the segment being hovered - its row is shown in bold
function levelRows(s, kind, level) {
  const isPlants = kind === "plants";
  const list = isPlants ? s.plantsByLevel : s.byLevel;        // [[level, value], ...]
  const total = d3.sum(list, d => d[1]);                      // for the percentages

  const rows = [
    [isPlants ? "Total plants" : "Total population served", fmt(Math.round(total))],
    { heading: isPlants ? "Plants by treatment level" : "Population by treatment level" }
  ];
  list.forEach(([lvl, value]) =>
    rows.push([lvl, `${fmt(Math.round(value))} (${pct(value / total)})`, lvl === level]));
  return rows;
}

// Tooltip rows for hovering a country NAME (overall details for that country)
function countryRows(s) {
  const rows = [
    ["Plants",            `${fmt(s.plants)} (rank #${s.plantRank})`],
    ["Population served", s.pop > 0 ? `${fmt(Math.round(s.pop))} (rank #${s.popRank})` : "no data"],
    // Sum of the WASTE_DIS column, in cubic meters per day (m³/day)
    ["Total discharge (m³/day)", fmt(Math.round(s.discharge * 100) / 100)]
  ];
  if (s.byLevel.length) {
    rows.push({ heading: "Population by treatment level" });
    s.byLevel.forEach(([level, pop]) => rows.push([level, fmt(Math.round(pop))]));
  }
  return rows;
}

// ---- Reusable bar chart ----------------------------------------------
// sel:  where to draw (e.g. "#chart1")
// rows: array of [label, total] pairs; the total sets the bar's full length
// options: horizontal (bars go sideways), unit (text for tooltips),
//          stats (optional Map from buildCountryStats; enables country hover + zoom),
//          segmentsOf (optional: label -> [[level, value], ...]; splits each bar into
//                      coloured segments. Without it each bar is one block),
//          barDetails (optional: (label, level) -> tooltip rows for a hovered segment),
//          tickFormat (optional: function that turns a number into an axis label)
// Returns { zoomTo(country) } - call zoomTo(null) to zoom back out.
function barChart(sel, rows, { horizontal, unit, stats, segmentsOf, barDetails, tickFormat }) {
  const rowH = 16;   // height of each row in pixels for horizontal charts
  const zoomable = horizontal && stats;   // only the country charts can zoom

  // Margins leave room for the axes and labels
  const m = { top: horizontal ? 30 : 10, right: 20, bottom: horizontal ? 30 : 40, left: horizontal ? 150 : 70 };
  // Horizontal charts grow taller with every row; vertical ones are a fixed height
  const w = 880, h = horizontal ? m.top + m.bottom + rows.length * rowH : 300;

  // Create the <svg> element inside the chart's <div>
  const svg = d3.select(sel).append("svg")
    .attr("viewBox", [0, 0, w, h]).attr("width", w).attr("height", h)
    .attr("role", "img")
    .classed("zoomable", !!zoomable);   // CSS hook: pointer cursor on bars

  const labels = rows.map(d => d[0]);
  const max = d3.max(rows, d => d[1]);
  const totals = new Map(rows);          // label -> total, used when zooming

  // Scales turn data into pixel positions:
  //  cat: one slot per label (country or level)
  //  val: bar length for the number
  const cat = d3.scaleBand().domain(labels).padding(0.2)
    .range(horizontal ? [m.top, h - m.bottom] : [m.left, w - m.right]);
  const val = d3.scaleLinear().domain([0, max]).nice()
    .range(horizontal ? [m.left, w - m.right] : [h - m.bottom, m.top]);
  const fullDomain = val.domain();       // remember the un-zoomed range for resetting

  // ---- Value axis (numbers) ----
  // Labels come from tickFormat if given, otherwise "~s" (short labels like 10M).
  const valueFormat = tickFormat || d3.format("~s");

  // Builds an axis for the current scale. makeAxis is called again after zooming
  // because the scale's range of numbers has changed.
  const makeAxis = side => {
    const axis = side(val).ticks(6).tickFormat(valueFormat);
    // Plant counts can't be fractions, so when zoomed far in, keep whole-number ticks only
    if (unit === "plants") axis.tickValues(val.ticks(6).filter(Number.isInteger));
    return axis;
  };

  // The value axis at the bottom (horizontal) or left (vertical)...
  const valueAxisG = svg.append("g")
    .attr("transform", horizontal ? `translate(0,${h - m.bottom})` : `translate(${m.left},0)`);
  // ...and tall horizontal charts get a copy at the top
  const topAxisG = horizontal ? svg.append("g").attr("transform", `translate(0,${m.top})`) : null;

  // Draws (or redraws) the value axes. animate = true slides them to the new scale.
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
    .attr("class", zoomable ? "country-axis" : null)   // CSS hook for the hover styling
    .attr("transform", horizontal ? `translate(${m.left},0)` : `translate(0,${h - m.bottom})`)
    .call(horizontal ? d3.axisLeft(cat) : d3.axisBottom(cat));

  // Work out one rectangle per segment. Each has: label (country/level), level,
  // value, and start (where the segment begins along the bar).
  const rects = rows.flatMap(([label, total]) => {
    // Not split (chart 3): a single rectangle, coloured by its own label
    if (!segmentsOf) return [{ label, level: label, value: total, start: 0 }];

    // Split: place each level's segment after the previous one
    let start = 0;
    return segmentsOf(label).map(([level, value]) => {
      const r = { label, level, value, start };
      start += value;
      return r;
    });
  });

  // When zoomed, bars longer than the chart must be cut off at the edge, so the
  // bars sit inside a clip region covering just the plotting area.
  const clipId = sel.replace("#", "") + "-clip";
  if (zoomable) {
    svg.append("clipPath").attr("id", clipId)
      .append("rect").attr("x", m.left).attr("y", 0)
      .attr("width", w - m.left - m.right).attr("height", h);
  }

  // Sets each rectangle's position and size from the scales. Used for the first
  // draw and (on a transition) whenever the zoom changes.
  const place = selection => selection
    .attr("x", d => horizontal ? val(d.start) : cat(d.label))
    .attr("y", d => horizontal ? cat(d.label) : val(d.value))
    .attr("width", d => horizontal ? val(d.start + d.value) - val(d.start) : cat.bandwidth())
    .attr("height", d => horizontal ? cat.bandwidth() : h - m.bottom - val(d.value));

  // Draw the rectangles
  const bars = svg.append("g")
    .attr("clip-path", zoomable ? `url(#${clipId})` : null)
    .selectAll("rect").data(rects).join("rect")
    .attr("class", d => `bar ${levelClass(d.level)}`)        // colour comes from the level
    // Hovering a segment shows details (with its own level in bold) if barDetails
    // was given, otherwise just the segment's value.
    .on("mousemove", (event, d) => showTip(event, d.label,
      barDetails ? barDetails(d.label, d.level) : [[capitalise(unit), fmt(Math.round(d.value))]]))
    .on("mouseleave", hideTip);
  place(bars);

  // Country charts only
  if (zoomable) {
    // Clicking a bar zooms to its country
    bars.on("click", (event, d) => setZoom(d.label));

    // Hovering a country NAME shows its overall details and outlines its bars in
    // both charts; clicking the name zooms to it.
    catAxis.selectAll(".tick text")
      .on("mousemove", (event, country) => {
        const s = stats.get(country);
        if (s) showTip(event, `${country}${s.iso ? " (" + s.iso + ")" : ""}`, countryRows(s));
        // Outline every segment whose label matches this country
        d3.selectAll(".bar").classed("highlight", d => d.label === country);
      })
      .on("mouseleave", () => {
        hideTip();
        d3.selectAll(".bar").classed("highlight", false);   // clear the outline
      })
      .on("click", (event, country) => setZoom(country));
  }

  // Zooms this chart so the given country's bar fills the chart's full length
  // (or back to the full range if country is null, or has no bar in this chart).
  function zoomTo(country) {
    const total = zoomable && country ? totals.get(country) : undefined;

    // Domain 0..(the country's total) puts the end of its bar at the chart's right edge.
    // (Use total * 2 here instead to make it fill only half the length.)
    const newMax = total ? total : fullDomain[1];
    val.domain(total ? [0, newMax] : fullDomain);

    // Make the selected country's name bold (the .selected class is styled in styles.css)
    catAxis.selectAll(".tick text").classed("selected", name => zoomable && name === country);

    // Slide the axes and bars to the new scale
    drawValueAxes(true);
    place(bars.transition().duration(600));

    // Fade bars that now run past the edge of the chart
    bars.classed("clipped", d => total !== undefined && totals.get(d.label) > newMax);

    // Scroll the chart's box so the zoomed country's row is in view
    if (total) {
      const box = svg.node().parentNode;
      box.scrollTo({ top: cat(country) + cat.bandwidth() / 2 - box.clientHeight / 2, behavior: "smooth" });
    }
  }

  return { zoomTo };
}

// Turns "plants" into "Plants" for tooltip labels
function capitalise(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
