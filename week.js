// Week CSV parsing for the popup. Columns: day, clock in, clock out, project, task.
// Header row optional. Day is a weekday (Mon, Monday) meaning that day of the week open in HiBob, or a date
// (dd/mm/yyyy or yyyy-mm-dd); times H:MM. Blank project/task use the popup's saved values.
// Several rows with the same day become several entries on that day.

function parseCsv(text) {
	const rows = [];
	let row = [];
	let field = "";
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (c === '"') {
				quoted = false;
			} else {
				field += c;
			}
		} else if (c === '"') {
			quoted = true;
		} else if (c === ",") {
			row.push(field);
			field = "";
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && text[i + 1] === "\n") i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else {
			field += c;
		}
	}
	row.push(field);
	rows.push(row);
	return rows.map((r) => r.map((f) => f.trim())).filter((r) => r.some(Boolean));
}

const pad2 = (n) => String(n).padStart(2, "0");

// Returns dd/mm/yyyy, the format HiBob shows on the timesheet, or null.
function normalizeDate(text) {
	const uk = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
	if (!uk && !iso) return null;
	const [d, mo, y] = uk ? [uk[1], uk[2], uk[3]] : [iso[3], iso[2], iso[1]];
	const date = new Date(+y, mo - 1, +d);
	return date.getDate() === +d && date.getMonth() === mo - 1 ? `${pad2(d)}/${pad2(mo)}/${y}` : null;
}

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

// "Mon", "monday", "Thurs" → "mon"/"thu", the lowercase start of HiBob's day labels ("Mon, 07/12/2026"), or null.
function normalizeDay(text) {
	const t = text.toLowerCase();
	const day = t.length >= 3 && WEEKDAYS.find((d) => d.startsWith(t));
	return day ? day.slice(0, 3) : null;
}

function normalizeTime(text) {
	const m = text.match(/^(\d{1,2})[:.](\d{2})$/);
	return m && +m[1] <= 23 && +m[2] <= 59 ? `${pad2(m[1])}:${m[2]}` : null;
}

function parseWeekCsv(text, defaults = {}) {
	const rows = parseCsv(text.replace(/^﻿/, ""));
	// Header ("Day", ...): a first cell that's neither a day nor date-like. A mistyped date still gets reported.
	if (rows.length && !/\d/.test(rows[0][0]) && !normalizeDay(rows[0][0])) rows.shift();
	const entries = [];
	const errors = [];
	rows.forEach(([date, clockIn, clockOut, project, task], i) => {
		const line = `Row ${i + 1}`;
		const entry = {
			date: normalizeDay(date || "") || normalizeDate(date || ""),
			clockIn: normalizeTime(clockIn || ""),
			clockOut: normalizeTime(clockOut || ""),
			project: project || defaults.project || "",
			task: task || defaults.task || "",
		};
		if (!entry.date) return errors.push(`${line}: bad day "${date || ""}"`);
		if (!entry.clockIn || !entry.clockOut) return errors.push(`${line}: bad time "${clockIn || ""}" / "${clockOut || ""}"`);
		if (entry.clockOut <= entry.clockIn) return errors.push(`${line}: clock out must be after clock in`);
		if (!entry.project || !entry.task) return errors.push(`${line}: no project/task (and none saved in the popup)`);
		entries.push(entry);
	});
	if (!rows.length) errors.push("CSV is empty");
	return { entries, errors };
}

if (typeof module !== "undefined") module.exports = { parseWeekCsv };
