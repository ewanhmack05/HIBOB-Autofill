const byNorm = (s) => (s || "").trim().toLowerCase();
let PROJECTS_CACHE = []; // [{ name, tasks: [{ name, isArchived? }] }]

// Elements
const elProject = document.getElementById("project");
const elTask = document.getElementById("task");
const elToggle = document.getElementById("autoFillCheckbox");
const elAutoClockIn = document.getElementById("autoClockInCheckbox");
const elSave = document.getElementById("saveSettingsBtn");
const elFill = document.getElementById("fill");
const elStatus = document.getElementById("status");
const sugProject = document.getElementById("projectSuggest");
const sugTask = document.getElementById("taskSuggest");
const elFavSave = document.getElementById("favSave");
const elFavChips = document.getElementById("favChips");
const elWeekCsv = document.getElementById("weekCsv");
const elWeekSummary = document.getElementById("weekSummary");
const elFillWeek = document.getElementById("fillWeek");

// ---------- Validation / state ----------
function validateFields() {
	const hasProject = elProject.value.trim().length > 0;
	const hasTask = elTask.value.trim().length > 0;

	elTask.disabled = !hasProject;
	elFill.disabled = !(hasProject && hasTask);
	elSave.disabled = !(hasProject && hasTask);

	if (hasProject) elProject.classList.remove("error");
	if (hasTask) elTask.classList.remove("error");
}

function showErrors() {
	if (!elProject.value.trim()) elProject.classList.add("error");
	if (!elTask.value.trim()) elTask.classList.add("error");
}

// Clear buttons
function wireClearButtons() {
	document.querySelectorAll(".clear-btn").forEach((btn) => {
		btn.addEventListener("click", (e) => {
			e.preventDefault();
			const field = btn.dataset.clear;
			const input = document.getElementById(field);
			if (input) {
				input.value = "";
				input.dispatchEvent(new Event("input", { bubbles: true }));
				input.dispatchEvent(new Event("change", { bubbles: true }));
				input.focus();
				validateFields();
			}
		});
	});
}

// ---------- Settings ----------
async function loadSettings() {
	const data = await chrome.storage.sync.get(["project", "task", "autofillModal", "autoClockIn"]);

	elProject.value = data.project || "";
	elTask.value = data.task || "";
	elToggle.checked = !!data.autofillModal;
	elAutoClockIn.checked = !!data.autoClockIn;
}

async function saveSettings() {
	// content.js watches storage, so the toggle takes effect in open tabs immediately
	await chrome.storage.sync.set({
		project: elProject.value.trim(),
		task: elTask.value.trim(),
		autofillModal: elToggle.checked,
		autoClockIn: elAutoClockIn.checked,
	});
}

// ---------- Fill ----------
// Sends to the active tab, injecting content.js first if it isn't loaded. Resolves with the tab's reply.
async function sendToActiveTab(message) {
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	if (!tab?.id) return { ok: false, reason: "no active tab" };

	const send = () => chrome.tabs.sendMessage(tab.id, message);
	try {
		return await send();
	} catch (e) {
		if (!String(e?.message).includes("Receiving end does not exist")) return { ok: false, reason: String(e?.message || e) };
		try {
			await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
			return await send();
		} catch (e2) {
			return { ok: false, reason: "Could not reach the page. Is a HiBob tab active?" };
		}
	}
}

// Handed to the background worker because the popup closes straight after.
function triggerFill() {
	chrome.runtime.sendMessage({
		type: "FILL_ACTIVE_TAB",
		fill: { project: elProject.value.trim(), task: elTask.value.trim(), autoClockIn: elAutoClockIn.checked },
	});
}

// ---------- Week CSV ----------
// Parsed entries live in local storage so they survive the popup closing (e.g. while the file picker is open).
function showWeek(entries, errors = []) {
	const days = new Set(entries.map((e) => e.date)).size;
	if (errors.length) {
		elWeekSummary.textContent = errors.slice(0, 5).join("\n") + (errors.length > 5 ? `\n…and ${errors.length - 5} more` : "");
	} else {
		elWeekSummary.textContent = entries.length ? `${entries.length} entries across ${days} days ready.` : "";
	}
	elFillWeek.disabled = !entries.length || errors.length > 0;
}

async function loadWeekCsv(file) {
	const { entries, errors } = parseWeekCsv(await file.text(), { project: elProject.value.trim(), task: elTask.value.trim() });
	if (!errors.length) await chrome.storage.local.set({ weekEntries: entries });
	showWeek(errors.length ? [] : entries, errors);
}

async function fillWeek() {
	const { weekEntries = [] } = await chrome.storage.local.get("weekEntries");
	elFillWeek.disabled = true;
	elWeekSummary.textContent = "Filling… keep the HiBob timesheet tab open.";
	const reply = await sendToActiveTab({ type: "FILL_WEEK", entries: weekEntries });
	if (!reply) {
		elWeekSummary.textContent = "None of the CSV's days are on this page. Open the attendance timesheet for the week.";
	} else {
		const results = reply.results || [{ ok: false, reason: reply.reason }];
		const filled = results.filter((r) => r.ok && !r.skipped).length;
		const notes = results.filter((r) => !r.ok || r.skipped).map((r) => r.reason);
		elWeekSummary.textContent = [`${filled} days filled.`, ...notes].join("\n");
	}
	elFillWeek.disabled = false;
}

// ---------- Hardcoded projects ----------
async function loadHardcodedProjects() {
	try {
		const url = chrome.runtime.getURL("static-projects.json");
		const res = await fetch(url);
		const json = await res.json();
		const array = Array.isArray(json) ? json : Array.isArray(json.results) ? json.results : [];
		PROJECTS_CACHE = array
			.map((p) => ({
				name: p?.name || "",
				tasks: Array.isArray(p?.tasks)
					? p.tasks.map((t) => ({
							name: t?.name || "",
							isArchived: !!t?.isArchived,
						}))
					: [],
			}))
			.filter((p) => p.name);
		elStatus.textContent = `Loaded ${PROJECTS_CACHE.length} projects.`;
	} catch (e) {
		PROJECTS_CACHE = [];
		elStatus.textContent = "Could not load static-projects.json";
		console.warn("[HiBob Autofill] Failed to load static-projects.json", e);
	}
}

// ---------- Autosuggest ----------
function makeAutosuggest(inputEl, panelEl, provider, onChoose) {
	let items = [];
	let active = -1;
	const MAX = 20;

	function close() {
		panelEl.classList.remove("open");
		panelEl.innerHTML = "";
		active = -1;
	}
	function open() {
		document.querySelectorAll(".suggest").forEach((p) => {
			if (p !== panelEl) p.classList.remove("open");
		});
		panelEl.classList.add("open");
	}
	function render(list) {
		panelEl.innerHTML = "";
		list.slice(0, MAX).forEach((text, idx) => {
			const div = document.createElement("div");
			div.className = "option";
			div.textContent = text;
			div.setAttribute("role", "option");
			if (idx === active) div.classList.add("active");
			div.addEventListener("mousedown", (e) => {
				e.preventDefault();
				choose(idx);
			});
			panelEl.appendChild(div);
		});
	}
	function choose(index) {
		if (index < 0 || index >= items.length) return;
		const value = items[index];
		inputEl.value = value;
		onChoose?.(value);
		close();
		validateFields();
	}
	function recompute() {
		const q = inputEl.value;
		const list = provider(q) || [];
		items = list;
		active = -1;
		if (!list.length) {
			close();
			return;
		}
		render(items);
		open();
	}

	inputEl.addEventListener("input", recompute);
	inputEl.addEventListener("focus", recompute);
	inputEl.addEventListener("blur", () => setTimeout(close, 120));
	inputEl.addEventListener("keydown", (e) => {
		const opened = panelEl.classList.contains("open");
		if (!opened && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
			recompute();
			return;
		}
		if (!opened) return;
		if (e.key === "ArrowDown") {
			e.preventDefault();
			active = Math.min(active + 1, Math.min(items.length, MAX) - 1);
			render(items);
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			active = Math.max(active - 1, 0);
			render(items);
		} else if (e.key === "Enter") {
			e.preventDefault();
			if (active >= 0) choose(active);
			else if (items.length) choose(0);
		} else if (e.key === "Escape") {
			close();
		}
	});

	return { close, recompute };
}

// Providers
function projectProvider(query) {
	const q = byNorm(query);
	const names = PROJECTS_CACHE.map((p) => p.name);
	if (!q) return names.slice(0, 20);
	const starts = names.filter((n) => byNorm(n).startsWith(q));
	const includes = names.filter((n) => !byNorm(n).startsWith(q) && byNorm(n).includes(q));
	return [...starts, ...includes];
}
function taskProviderFactory(getProjectName) {
	return function taskProvider(query) {
		const proj = PROJECTS_CACHE.find((p) => byNorm(p.name) === byNorm(getProjectName()));
		const taskNames = (proj?.tasks || []).filter((t) => !t.isArchived).map((t) => t.name);
		const q = byNorm(query);
		if (!q) return taskNames.slice(0, 20);
		const starts = taskNames.filter((n) => byNorm(n).startsWith(q));
		const includes = taskNames.filter((n) => !byNorm(n).startsWith(q) && byNorm(n).includes(q));
		return [...starts, ...includes];
	};
}

// ---------- FAVOURITES ----------
const FAV_KEY = "favorites"; // [{ id, label, project, task, createdAt }]

async function readFavourites() {
	const obj = await chrome.storage.sync.get(FAV_KEY);
	const favs = obj[FAV_KEY];
	return Array.isArray(favs) ? favs : [];
}
async function writeFavourites(favs) {
	await chrome.storage.sync.set({ [FAV_KEY]: favs });
}

function makeLabel(project, task) {
	if (project && task) return `${project} - ${task}`;
	return project || task || "Favourite";
}

async function saveFavouriteFromCurrent() {
	const project = elProject.value.trim();
	const task = elTask.value.trim();

	if (!project) {
		elStatus.textContent = "Select a project before saving a favourite.";
		return;
	}

	const favs = await readFavourites();
	const exists = favs.find((f) => f.project === project && f.task === task);
	if (exists) {
		elStatus.textContent = "Already in favourites.";
		return;
	}

	const fav = {
		id: String(Date.now()),
		label: makeLabel(project, task),
		project,
		task,
		createdAt: Date.now(),
	};

	const next = [fav, ...favs].slice(0, 12);
	await writeFavourites(next);
	renderFavourites(next);
	elStatus.textContent = "Saved to favourites.";
}

async function applyFavouriteAndFill(f) {
	elProject.value = f.project || "";
	elTask.value = f.task || "";

	await chrome.storage.sync.set({
		project: elProject.value.trim(),
		task: elTask.value.trim(),
	});

	triggerFill();
	window.close();
}

async function deleteFavourite(id) {
	const favs = await readFavourites();
	const next = favs.filter((f) => f.id !== id);
	await writeFavourites(next);
	renderFavourites(next);
}

function renderFavourites(favs) {
	elFavChips.innerHTML = "";
	if (!Array.isArray(favs) || !favs.length) return;

	favs.forEach((f) => {
		const chip = document.createElement("div");
		chip.className = "chip";
		chip.title = makeLabel(f.project, f.task);
		chip.textContent = makeLabel(f.project, f.task); // not f.label: older favourites stored "Project- Task"

		chip.addEventListener("click", (e) => {
			e.preventDefault();
			applyFavouriteAndFill(f);
		});

		const kill = document.createElement("span");
		kill.className = "kill";
		kill.textContent = "×";
		kill.title = "Remove";
		kill.addEventListener("click", async (e) => {
			e.stopPropagation();
			await deleteFavourite(f.id);
		});

		chip.appendChild(kill);
		elFavChips.appendChild(chip);
	});
}

// ---------- Wire up ----------
document.addEventListener("DOMContentLoaded", async () => {
	await loadSettings();
	await loadHardcodedProjects();

	makeAutosuggest(elProject, sugProject, projectProvider, () => {
		elTask.value = "";
		validateFields();
	});
	makeAutosuggest(
		elTask,
		sugTask,
		taskProviderFactory(() => elProject.value),
	);

	elFavSave.addEventListener("click", saveFavouriteFromCurrent);
	renderFavourites(await readFavourites());

	elTask.addEventListener("focus", () => {
		if (!elProject.value.trim()) {
			elProject.classList.add("error");
		}
	});

	elSave.addEventListener("click", async () => {
		if (elSave.disabled) {
			showErrors();
			return;
		}
		await saveSettings();
		window.close();
	});
	elFill.addEventListener("click", () => {
		if (elFill.disabled) {
			showErrors();
			return;
		}
		triggerFill();
		window.close();
	});

	elWeekCsv.addEventListener("change", () => elWeekCsv.files[0] && loadWeekCsv(elWeekCsv.files[0]));
	elFillWeek.addEventListener("click", fillWeek);
	showWeek((await chrome.storage.local.get("weekEntries")).weekEntries || []);

	elProject.addEventListener("input", validateFields);
	elTask.addEventListener("input", validateFields);

	wireClearButtons();
	validateFields();
});
