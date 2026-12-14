// Run: node tests/week.test.js
const assert = require("assert");
const { parseWeekCsv } = require("../week.js");

const csv = '\uFEFFDate,Clock in,Clock out,Project,Task\r\n' +
	"08/12/2026,9:00,12:30,Smart Nano,DP Application\r\n" +
	'2026-12-08,13.15,17:30,"Project Admin- (Project Mgt, Platform & product architecture)",Triage\r\n' +
	"9/12/2026,09:00,17:00,,\r\n\r\n";
const { entries, errors } = parseWeekCsv(csv, { project: "ACL", task: "Triage" });
assert.deepStrictEqual(errors, []);
assert.deepStrictEqual(entries, [
	{ date: "08/12/2026", clockIn: "09:00", clockOut: "12:30", project: "Smart Nano", task: "DP Application" },
	{ date: "08/12/2026", clockIn: "13:15", clockOut: "17:30", project: "Project Admin- (Project Mgt, Platform & product architecture)", task: "Triage" },
	{ date: "09/12/2026", clockIn: "09:00", clockOut: "17:00", project: "ACL", task: "Triage" },
]);

// Weekdays, any case, short or long; a header of "Day" is dropped but a first row of "Mon" is kept.
const days = parseWeekCsv("Day,In,Out,P,T\nMon,9:00,10:00,A,B\nmonday,10:00,11:00,A,B\nTUES,9:00,10:00,A,B\nThurs,9:00,10:00,A,B\nsun,9:00,10:00,A,B");
assert.deepStrictEqual(days.errors, []);
assert.deepStrictEqual(days.entries.map((e) => e.date), ["mon", "mon", "tue", "thu", "sun"]);
assert.strictEqual(parseWeekCsv("Mon,9:00,10:00,A,B").entries.length, 1);

const bad = parseWeekCsv("31/02/2026,9:00,17:00,A,B\n10/12/2026,17:00,9:00,A,B\n10/12/2026,25:00,26:00,A,B\n10/12/2026,9:00,17:00,,\nMo,9:00,10:00,A,B\nFunday,9:00,10:00,A,B");
assert.strictEqual(bad.entries.length, 0);
assert.match(bad.errors[0], /bad day/);
assert.match(bad.errors[1], /after clock in/);
assert.match(bad.errors[2], /bad time/);
assert.match(bad.errors[3], /no project/);
assert.match(bad.errors[4], /bad day "Mo"/);
assert.match(bad.errors[5], /bad day "Funday"/);
assert.deepStrictEqual(parseWeekCsv("").errors, ["CSV is empty"]);
console.log("week.test.js passed");

// The sample week used for manual testing on HiBob must stay valid.
const sample = parseWeekCsv(require("fs").readFileSync(__dirname + "/week-sample.csv", "utf8"), { project: "Smart Nano", task: "AI" });
assert.deepStrictEqual(sample.errors, []);
assert.strictEqual(sample.entries.length, 25);
assert.strictEqual(new Set(sample.entries.map((e) => e.date)).size, 5);
const live = new Map(require("../static-projects.json").map((p) => [p.name, p.tasks.map((t) => t.name)]));
for (const e of sample.entries) assert.ok(live.get(e.project)?.includes(e.task), `${e.project} / ${e.task} not in static-projects.json`);
const sorted = [...sample.entries].sort((a, b) => (a.date + a.clockIn).localeCompare(b.date + b.clockIn));
sorted.forEach((e, i) => i && e.date === sorted[i - 1].date && assert.ok(e.clockIn >= sorted[i - 1].clockOut, `overlap on ${e.date} at ${e.clockIn}`));
console.log("week-sample.csv parses cleanly");

// The example offered for download in the popup.
const example = parseWeekCsv(require("fs").readFileSync(__dirname + "/../week-template.csv", "utf8"));
assert.deepStrictEqual(example.errors, []);
for (const e of example.entries) assert.ok(live.get(e.project)?.includes(e.task), `${e.project} / ${e.task} not in static-projects.json`);
console.log("week-template.csv parses cleanly");
