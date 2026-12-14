# HiBob Project Filler

A Chrome (MV3) extension that remembers your **Project** and **Project task** and fills the HiBob **Clock in** dialog's Project/Project task picker. It supports **autosuggest**, ⭐ **Favourites**, and optional auto clock-in.

---

## Features

- Fill Now button + optional auto-fill when the modal opens
- Autosuggest for Project/Task (from `static-projects.json`)
- Favourites: click to auto-fill a saved Project/Task combo
- Optional auto clock-in (clicks **Save** once the selection sticks)

- Custom toolbar icon (teal H, `rgb(70,136,136)`)

---

## Install (Chrome)

1. Go to `chrome://extensions/` (`edge://extensions/` on Edge)
2. Enable **Developer mode**
3. Click **Load unpacked** and select the project folder
4. (Optional) Pin the extension to the toolbar

> After editing files, click **Reload** on the extension card.

## Video Tutorial

https://github.com/user-attachments/assets/31419634-37da-4d32-8378-4037dd0c9930

---

## Usage

1. Click the extension icon
2. Type/select a **Project** and **Project task** (autosuggest enabled)
3. (Optional) Enable **auto-fill** when the modal opens and/or **automatically clock in**
4. Click **Save Settings** or **Fill Now**

## Usage Video

https://github.com/user-attachments/assets/e8787c71-e57f-4f07-b764-4b1a04915c1d

### Favourites

- Click ⭐ to save current combo
- Click a chip to auto-fill and close popup
- Remove a chip by clicking ×

### Fill a whole week from CSV

1. Open the HiBob attendance timesheet for the week, so the days are listed on the page
2. In the popup, pick a CSV under **Week CSV**, then click **Fill Week**
3. For each day it opens the day panel, adds one entry per row, fills Clock in / Clock out and Project/Project task, then clicks **Save**
4. Days that already have entries are **skipped**, never edited. It stops at the first day that fails, so an unsaved day isn't abandoned

CSV columns (header row optional), see [`week-template.csv`](week-template.csv):

```csv
Day,Clock in,Clock out,Project,Task
Mon,09:00,12:30,Smart Nano,DP Application
Mon,13:00,17:30,Smart Nano,DP Platform
Tue,09:00,17:30,,
```

- Day: `Mon`–`Sun` (or `Monday`, `Tues`…), meaning that day of the week open in HiBob. A date (`dd/mm/yyyy` or `yyyy-mm-dd`) also works, and is needed if the page lists more than one week
- Times: `H:MM` (24h)
- Several rows with the same day become several entries on that day
- Blank Project/Task use the ones selected in the popup
- Quote names with commas: `"Project Admin- (Project Mgt, Platform & product architecture)"`
- Parser test: `node tests/week.test.js`

---

## Data source: `static-projects.json`

Local-only data source for autosuggestions, generated from HiBob's `/api/attendance/employees/<id>/projects?includeArchivedTasks=false` (last refreshed 13/12/2026). Shape:

```json
{
	"results": [
		{ "name": "Project A", "tasks": [{ "name": "Task 1" }, { "name": "Task 2" }] },
		{ "name": "Project B", "tasks": [] }
	]
}
```

> Keep only the `name` fields.

---

## Permissions explained

- `storage`- store settings and favourites
- `scripting`- inject autofill logic if needed
- `activeTab`- target the current HiBob tab
- `contextMenus`- adds right-click autofill

---

## Autofill logic (inside `content.js`)

Only two controls are ever touched:

1. The **Project/Project task** picker (found via its label, inside the dialog)
2. The **Search** box in that picker's dropdown

It types the project name into Search, finds the project group by exact name, expands it if needed, then clicks the task whose `data-id` belongs to that project. Save is only clicked (when auto clock-in is on) after the picker shows the chosen task.

---

## Privacy

- No data leaves your machine
- No remote logging or API calls
- Only local extension storage used

---

## Troubleshooting

- ❌ Modal doesn’t fill: click **Fill Now** or reload the HiBob page first
- ❌ Suggestions missing: check `static-projects.json` format
- ❌ Slow dialog: increase `SETTLE_MS` in `content.js`; check the console for `[HiBob Autofill] fill failed:` messages
- ❌ Favourite doesn’t apply: make sure HiBob is the **active tab**

---
