# CSV Explorer (web)

A static, in-browser CSV plotting tool: pick a file, overlay up to 10 traces, denoise, and explore.
Everything runs locally in the browser. Nothing is uploaded.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests (CSV parser, formulas, colors, filters vs. scipy, figure builder, folder scanner)
npm run lint     # eslint, same flat config as echotops.github.io
npm run build    # static site in dist/ — host anywhere, or open via any static file server
```

## Opening data

- The file chip in the top bar (or press `/`) opens a searchable list of loaded files with the actions below it.
- **Open folder…** (Chrome/Edge) lists every `.csv`/`.tsv` under the folder (3 levels deep). **Reload** rescans and re-reads.
- **Open files…** or **drag & drop** works in every browser.
- A built-in demo dataset loads on start.

## Features

- 15 plot types: Line, Scatter (colored by a column), Line + markers, Step, Area, Bar, Histogram, Box, Violin, ECDF, 2D histogram, Correlation heatmap, Scatter matrix, **Spectrum** and **Spectrogram**.
- Up to 10 overlaid **traces** (`+ Add` stays pinned while the list scrolls; `−` removes). Each row is compact: **drag the ⠿ handle** (or Alt+↑/↓ on it) to reorder, **click the colored swatch to hide/show** the trace, the `L`/`R` button picks the axis, `▾` expands the color controls. Reordering keeps every trace's color.
- **Colors**: every trace has a color picker plus a box that takes `#2ca02c`, `2ca02c`, `rgb(44, 160, 44)` or `44,160,44`; clear the box to go back to the default palette color.
- **Formulas**: pick `ƒ custom formula…` for any trace *or the X axis* and type an expression of the columns, evaluated for every row — `chamber_psi - tank_psi`, `TIME_MS * 1e-3`, `sin(2*pi*time_s)`. Column names are case-insensitive; names with spaces go in brackets (`[sensor A] / [pressure (psi)]`). Supports `+ - * / % ^ **`, parentheses, the usual math functions (`sqrt`, `log`, `atan2`, `min`, `max`, …), `pi`, `e`, and `index` (the row number). Mistakes are explained under the box as you type. The formula text becomes the axis title / legend entry, and formulas work with filters and every plot type.
- **Names**: a trace's custom name (▾ dropdown) is used in the legend and for the automatic Y axis titles, left and right. *Color by* can also be a formula, with its own *Color bar name*.
- **Own X axis per trace**: in a trace's ▾ dropdown, *X axis* can be another column, the row index, or a formula, for data taken on a different timescale. The plot still uses the main X axis for its scale, ticks, title and hover; the trace is just drawn against it. (Line-style plots only.)
- **Data tab editing**: type over a column heading to rename it (plots and formulas that used it follow), drag any part of a column sideways to reorder (a line shows where it will land; Alt+←/→ in the name box also moves it), ✕ to remove, **+ Add column** for a new column from a formula of the others (the values are computed once and stored), and **Download CSV** for the edited table (all rows, full precision, named `<file>_edited.csv`). A formula in the Plot tab (a trace, the X axis, or a trace's own X) has **+ Add as column**, which saves it into the table and points the plot at the new column. Edits are kept per file while the app is open; **Reset edits** (or Reload) goes back to the file as loaded. Individual cells are not editable.
- **Sound**: on Line, Line + markers, Step, Area, Scatter and Spectrogram plots, the **Sound** button turns a trace into audio, taking X to be seconds (a 50 Hz wiggle is a 50 Hz tone). Play / pause, pick the trace, and set the speed (0.1× to 100×; faster is also higher pitched, like tape). Drag the **scrubber** on the X axis, or click the axis, to start from anywhere. Zooming or panning limits playback to what is in view. On a Spectrogram, drag the two **frequency bars** to hear only what lies between them; zooming moves them to the top and bottom of the window. The audio uses every sample, with your normalization and filter applied, and the volume is adjusted automatically.
- **Fourier analysis**: *Spectrum* plots each trace's amplitude spectrum (a sine of amplitude A shows as a peak of height A), with a window function, mean removal, a linear / power / dB scale, and optional Welch averaging for noisy data. *Spectrogram* shows how the frequencies of the first trace change over time, colored by the colormap (dB reads best). The sample rate is measured from the X axis (cycles per X unit, Hz when X is in seconds) or typed in under Process → Spectrum; a Process filter is applied before analysing. Gaps are dropped, so the data should be evenly sampled.
- **Table settings**: the ⚙ button on the Data and Stats tabs turns row lines, column lines, alternating row colors and (Data) line numbers on or off; the choice is remembered. Stripes and lines run the full width of the panel.
- **Filters**: moving average, median, Gaussian, exponential, Savitzky–Golay, Butterworth low/high-pass (cutoff in Hz, sample rate taken from the X column), Hampel despike.
- Normalization, log axes, 10 colormaps, each reversible (including cmocean's *Deep*, GLMakie's `:deep`), for the colored scatter, the 2D histogram and the Spectrogram (the correlation heatmap has its own red–blue scale), axis limits, light/dark theme (the plot cross-fades with the page), PNG export (the **PNG** button above the plot).
- **Colors follow the zoom**: zoomed in (or with typed axis limits), the colored scatter, 2D histogram and spectrogram spread the colormap over just the values in view; double-click or Reset zoom returns to the full scale. The correlation heatmap always stays on −1 to 1.
- **Plot interaction** (Line, Scatter, Line + markers, Step, Area, Bar): drag a box to zoom (a nearly flat or nearly upright box zooms only that way; or switch to **Pan**, or hold Shift to pan); drag along an axis to pan just that axis; scroll to zoom about the cursor (over an axis, only that axis; with Shift, only X); double-click or **Reset zoom** to go back. **← / →** step back and forward through the views you have been to; a new zoom or pan after stepping back replaces the views ahead. The zoom survives filter, color and theme changes. The hover readout lists every trace at the nearest X.
- **Font sizes** for the title and the axis labels are set under *Style → Labels* (the axis label size also covers the color bar title and the scatter matrix's column names).
- **LaTeX** in the title and axis labels: only what is between dollar signs is typeset, e.g. `Velocity ($\frac{m}{s}$)` keeps "Velocity" in the normal font. For the LaTeX font on words, put them inside the math: `$\text{words}$`.  MathJax is fetched from jsdelivr the first time a label uses it (offline, the label shows as plain text).
- **Style and Process** show only the settings the current plot type uses. The others are folded under *Not used by this plot*, each with the plot types that do use it (click one to switch to it).
- **Plot bar**: chips for anything altering the data (filter, normalization, log axes, limits) — click one to remove it — plus **Reset zoom** (double-clicking the plot does the same). A dotted crosshair follows the cursor next to the hover readout.
- If a combination can't be drawn (say a half-typed formula), the last good plot stays dimmed under an explanatory banner instead of going blank.
- **Layout**: drag the divider to resize the controls (double-click resets), click its arrow or press `[` to collapse them; below 900 px wide they become a slide-over drawer (☰ Controls). Widths are remembered.
- **Shortcuts** (ignored while typing): `/` file search, `←` `→` previous/next plot view, `T` theme, `[` sidebar, `Esc` closes the drawer.
- Handles `,` `;` tab and `|` delimiters, quoted fields, headerless files, `#` comments, NA/blank cells, ISO / US dates. 1M rows loads and plots in about a second.

## Layout

| Path | What |
|---|---|
| `src/lib/csv.js` | parser + type inference (numbers, UTC timestamps, text) |
| `src/lib/expression.js`, `autocomplete.js` | the formula language (adapted from vector-fields' `expression.js`) and its suggestions |
| `src/lib/plots.js` | turns a table + options into a figure: traces + layout (no DOM, fully unit-tested) |
| `src/lib/filters.js`, `fft.js`, `audio.js` | filters (checked against scipy output in `__fixtures__/filters.json`); spectrum and spectrogram; turning a trace into sound |
| `src/lib/tableEdit.js`, `tableView.js` | column edits and CSV export; the table's line / stripe settings |
| `src/lib/data.js`, `color.js`, `dom.js`, `types.js`, `applies.js` | shared helpers (statistics, colors, storage and downloads), the option defaults, and which settings apply to which plot types |
| `src/lib/files.js`, `chips.js`, `list.js`, `mathjax.js` | folder scanning; the removable "active filter" chips; trace reordering; loading MathJax |
| `src/plot/` | the canvas plot (no charting library): `chart.js` (figure → chart spec), `draw.js` (axes, series, hover, zoom box), `shapes.js` (box, violin, heatmap), `matrix.js` (scatter matrix), `ticks.js` / `axis.js` / `history.js` (ticks, scales, zoom, view history), `theme.js` / `colormap.js` / `colorRange.js` (colors), `text.js` / `math.js` (labels and LaTeX), `stats.js`, `hover.js`, `ease.js`, `player.js` (playback, scrubber and frequency band) |
| `src/components/` | React UI: `CanvasPlot.jsx` (the interactive canvas), `PlotView.jsx` (the bar around it), the control panels, tables and file menu |

The Python desktop prototype (`../csv_explorer.py`) is kept for reference.
