// HiBob Project Filler: content script.
// Touches exactly two controls: the "Project/Project task" picker and the Search box inside its dropdown.
if (!window.__hibobAutofillLoaded) {
	window.__hibobAutofillLoaded = true;

	const PICKER_LABEL = "project/project task";
	const DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"], mat-dialog-container';
	const TRIGGER_SELECTOR = 'div.bfe-wrap[tabindex="0"]';
	const SEARCH_SELECTOR = 'input.bfe-input[type="search"]';
	const SETTLE_MS = 150; // brief pause for the dialog's open animation; openPicker retries if it was too early
	const SCAN_DEBOUNCE_MS = 50;
	const OPEN_ATTEMPTS = 4;
	const OPEN_ATTEMPT_MS = 700;
	const TIMEOUT_MS = 8000;

	const log = (...args) => console.log("[HiBob Autofill]", ...args);
	const norm = (text) => (text || "").replace(/\s+/g, " ").trim().toLowerCase();
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

	function isVisible(el) {
		if (!el) return false;
		const rect = el.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== "hidden";
	}

	async function waitFor(getValue, timeoutMs = TIMEOUT_MS) {
		const end = performance.now() + timeoutMs;
		while (performance.now() < end) {
			const value = getValue();
			if (value) return value;
			await sleep(60);
		}
		return null;
	}

	// ---- Locating the picker ------------------------------------------------

	// Elements whose own text node passes test(normalisedText).
	function textElements(root, test) {
		const found = [];
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (test(norm(node.nodeValue))) found.push(node.parentElement);
		}
		return found;
	}

	const findPickerLabel = (root) => textElements(root, (t) => t.startsWith(PICKER_LABEL))[0] || null;

	// The trigger closest to the "Project/Project task" label, so no other dropdown can be picked.
	function findPickerTrigger(root) {
		for (let el = findPickerLabel(root); el && el !== root.parentNode; el = el.parentElement) {
			const trigger = el.querySelector(TRIGGER_SELECTOR);
			if (trigger) return isVisible(trigger) ? trigger : null;
		}
		return null;
	}

	function findPickerDialog() {
		return [...document.querySelectorAll(DIALOG_SELECTOR)].find((d) => isVisible(d) && findPickerTrigger(d)) || null;
	}

	// ---- Interacting --------------------------------------------------------

	function clickLikeUser(el) {
		const rect = el.getBoundingClientRect();
		const opts = { bubbles: true, clientX: rect.left + Math.min(10, rect.width / 2), clientY: rect.top + Math.min(10, rect.height / 2) };
		el.dispatchEvent(new PointerEvent("pointerdown", { ...opts, pointerId: 1, pointerType: "mouse" }));
		el.dispatchEvent(new MouseEvent("mousedown", opts));
		el.dispatchEvent(new MouseEvent("mouseup", opts));
		el.dispatchEvent(new PointerEvent("pointerup", { ...opts, pointerId: 1, pointerType: "mouse" }));
		el.click();
	}

	// Opens the picker and returns its search box: the one that gets focus or newly appears.
	// Re-clicks if nothing opened, since a click during the dialog's open animation can be ignored.
	async function openPicker(trigger) {
		const visibleSearches = () => [...document.querySelectorAll(SEARCH_SELECTOR)].filter(isVisible);
		const before = new Set(visibleSearches());
		const opened = () => visibleSearches().find((input) => input === document.activeElement || !before.has(input));
		for (let attempt = 0; attempt < OPEN_ATTEMPTS; attempt++) {
			trigger.scrollIntoView({ block: "center" });
			clickLikeUser(trigger);
			const search = await waitFor(opened, OPEN_ATTEMPT_MS);
			if (search) return search;
		}
		return null;
	}

	function typeInto(input, text) {
		input.focus();
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
	}

	// The results list that belongs to this search box (nearest one up the tree).
	function listFor(searchInput) {
		for (let el = searchInput.parentElement; el; el = el.parentElement) {
			const list = el.querySelector("ul.btl-list");
			if (list) return list;
		}
		return null;
	}

	const itemName = (li) => norm(li.querySelector(".btl-item-name")?.textContent);

	function findProjectGroup(project) {
		return (list) => [...list.querySelectorAll("li.btl-item-group")].find((li) => itemName(li) === norm(project));
	}

	// Tasks carry data-id="<projectId>/<taskId>", so only the chosen project's tasks are considered.
	function findTask(groupId, task) {
		const want = norm(task);
		return (list) => {
			const items = [...list.querySelectorAll("li.btl-item-option")].filter((li) => (li.dataset.id || "").startsWith(groupId + "/"));
			return items.find((li) => itemName(li) === want) || items.find((li) => itemName(li).includes(want));
		};
	}

	async function clickSave(trigger, searchInput) {
		const dialog = trigger.closest(DIALOG_SELECTOR);
		const save = dialog && [...dialog.querySelectorAll("button")].find((b) => norm(b.textContent) === "save");
		if (!save) return log("save button not found in dialog, not clocking in");
		if (isVisible(searchInput)) searchInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		await sleep(200);
		save.click();
	}

	async function fill(root, { project, task, autoClockIn }) {
		const fail = (reason) => (log("fill failed:", reason), { ok: false, reason });
		if (!project || !task) return fail("project/task not set");

		const trigger = root && findPickerTrigger(root);
		if (!trigger) return fail("Project/Project task picker not found");

		const search = await openPicker(trigger);
		if (!search) return fail("picker search box did not open");
		typeInto(search, project);

		const inList = (find) => waitFor(() => {
			const list = listFor(search);
			return list && find(list);
		});

		const group = await inList(findProjectGroup(project));
		if (!group) return fail(`project "${project}" not found`);
		if (!group.classList.contains("expanded")) group.querySelector(".btl-item-chevron")?.click();

		const item = await inList(findTask(group.dataset.id, task));
		if (!item) return fail(`task "${task}" not found under "${project}"`);
		item.scrollIntoView({ block: "nearest" });
		item.click();

		const selected = await waitFor(() => norm(trigger.textContent).includes(norm(task)), 3000);
		if (!selected) return fail("selection did not stick");

		if (autoClockIn) await clickSave(trigger, search);
		log("filled:", project, "/", task);
		return { ok: true };
	}

	async function settings(overrides = {}) {
		const stored = await chrome.storage.sync.get(["project", "task", "autoClockIn"]);
		return {
			project: overrides.project ?? stored.project,
			task: overrides.task ?? stored.task,
			autoClockIn: overrides.autoClockIn ?? stored.autoClockIn,
		};
	}

	// ---- Auto-fill when the dialog opens -----------------------------------

	const handledDialogs = new WeakSet();
	let observer = null;
	let busy = false;
	let scanQueued = false;

	async function autofillOpenDialog() {
		scanQueued = false;
		if (busy) return;
		const dialog = findPickerDialog();
		if (!dialog || handledDialogs.has(dialog)) return;

		handledDialogs.add(dialog);
		busy = true;
		try {
			await sleep(SETTLE_MS);
			await fill(dialog, await settings());
		} catch (e) {
			log("error:", e);
		} finally {
			busy = false;
		}
	}

	function setWatching(enabled) {
		if (enabled && !observer) {
			observer = new MutationObserver(() => {
				if (!scanQueued) {
					scanQueued = true;
					setTimeout(autofillOpenDialog, SCAN_DEBOUNCE_MS);
				}
			});
			observer.observe(document.documentElement, { childList: true, subtree: true });
			autofillOpenDialog();
		} else if (!enabled && observer) {
			observer.disconnect();
			observer = null;
		}
	}

	// ---- Week import: one timesheet entry per CSV row ----------------------
	// Attendance page (checked against the live DOM): days are ag-grid rows reading "Thu, 10/12/2026"; clicking one opens
	// #attendance-right-panel. An empty day shows an "Add entry" button; a day with entries opens read-only (pencil
	// button), and in edit mode a clock-add button adds another entry. Each entry is an <app-attendance-entry>.

	const DAY_PANEL_SELECTOR = "#attendance-right-panel";
	const ENTRY_SELECTOR = "app-attendance-entry";
	const TIME_PICKER_SELECTOR = "span.bfe-input.btmpckr-input";
	const ADD_ANOTHER_SELECTOR = 'button[data-icon-before="clock-add"]';

	const buttonByText = (root, text) => [...root.querySelectorAll("button")].find((b) => isVisible(b) && norm(b.textContent) === text);
	// "Thu, 10/12/2026" but not the cycle picker or the "Week 07/12/2026 - ..." row, which also contain the date.
	// `date` is a date ("10/12/2026") or a weekday from the CSV ("thu").
	const isDayLabel = (date) => (t) => /^[a-z]{3}, /.test(t) && (/^\d/.test(date) ? t.includes(date) : t.startsWith(date + ", "));
	const dayRows = (date) => textElements(document.body, isDayLabel(date)).filter((el) => !el.closest(DAY_PANEL_SELECTOR));

	// The side panel, once it shows `date` and has finished loading its entries section.
	function findDayPanel(date) {
		const panel = document.querySelector(DAY_PANEL_SELECTOR);
		if (!panel || !isVisible(panel) || !textElements(panel, isDayLabel(date)).length) return null;
		const loaded = buttonByText(panel, "add entry") || textElements(panel, (t) => t.startsWith("entries (")).length;
		return loaded ? panel : null;
	}

	async function openDay(date) {
		if (findDayPanel(date)) return true;
		const row = dayRows(date)[0];
		if (!row) return false;
		row.scrollIntoView({ block: "center" });
		clickLikeUser(row);
		return Boolean(await waitFor(() => findDayPanel(date)));
	}

	// The time picker is a pair of hour/minute inputs that only commit their value to HiBob's form on blur.
	// Blur events are dispatched explicitly because focus()/blur() fire none when the window isn't focused;
	// without them the box shows the time but Save fails with "Missing clock in".
	async function fillTime(picker, time) {
		const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
		const [hours, minutes] = time.split(":");
		for (const [selector, value] of [["input.btmpckr-input-hours", hours], ["input.btmpckr-input-minutes", minutes]]) {
			const input = picker.querySelector(selector);
			if (!input) return false;
			input.focus();
			input.dispatchEvent(new FocusEvent("focus"));
			input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
			setValue.call(input, value);
			input.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
			input.dispatchEvent(new FocusEvent("blur"));
			input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
			await sleep(50);
		}
		return true;
	}

	const panelEntries = (date) => {
		const panel = findDayPanel(date);
		return panel ? [...panel.querySelectorAll(ENTRY_SELECTOR)] : [];
	};

	// Leaves exactly `count` entries in the panel. All are added before any is filled: adding one re-renders the
	// others and scrambles values already typed into them. Tops up rather than adding `count`, and trims extras,
	// because after a panel reload HiBob can bring back draft entries from the first attempt.
	// Only used on days that had no saved entries, so every entry here is an unsaved draft.
	async function addEmptyEntries(date, count) {
		while (panelEntries(date).length < count) {
			// Never the pencil: that edits the day's existing entries. clock-add appears a moment after the first add.
			const addButton = await waitFor(() => {
				const panel = findDayPanel(date);
				return panel && (buttonByText(panel, "add entry") || [...panel.querySelectorAll(ADD_ANOTHER_SELECTOR)].find(isVisible));
			});
			if (!addButton) return false;
			const before = panelEntries(date).length;
			clickLikeUser(addButton);
			if (!(await waitFor(() => panelEntries(date).length > before))) return false;
		}
		await sleep(SETTLE_MS); // let any restored drafts land before trimming
		for (const extra of panelEntries(date).slice(count)) {
			const remove = extra.querySelector('button[data-icon-before="delete"]');
			if (!remove) return false;
			clickLikeUser(remove);
		}
		return Boolean(await waitFor(() => panelEntries(date).length === count));
	}

	async function fillEntry(card, date, entry) {
		const fail = (reason) => ({ ok: false, reason: `${date} ${entry.clockIn}: ${reason}` });
		const pickers = card.querySelectorAll(TIME_PICKER_SELECTOR);
		if (pickers.length < 2 || !(await fillTime(pickers[0], entry.clockIn)) || !(await fillTime(pickers[1], entry.clockOut))) {
			return fail("clock in/out inputs not found");
		}
		// The dropdown closes itself after a pick. Don't send Escape: it closes the whole day panel and drops the draft.
		const result = await fill(card, { project: entry.project, task: entry.task, autoClockIn: false });
		return result.ok ? result : fail(result.reason);
	}

	// Resolves true once a request whose URL matches `pattern` finishes, false after timeoutMs. Uses Resource
	// Timing because a content script can't see the page's own XHRs.
	function waitForRequest(pattern, timeoutMs) {
		return new Promise((resolve) => {
			const done = (seen) => {
				observer.disconnect();
				clearTimeout(timer);
				resolve(seen);
			};
			const observer = new PerformanceObserver((list) => list.getEntries().some((e) => pattern.test(e.name)) && done(true));
			observer.observe({ type: "resource" });
			const timer = setTimeout(() => done(false), timeoutMs);
		});
	}

	async function saveDay(date) {
		const panel = findDayPanel(date);
		const save = panel && buttonByText(panel, "save");
		if (!save) return { ok: false, reason: `${date}: Save button not found` };
		// The Save button vanishes at once, before HiBob's server answers. When it answers (~0.5s later) HiBob
		// refetches the open day's history and redraws the panel from it; if the next day is open by then, its
		// draft is wiped. So wait for that refetch before moving on.
		const refreshed = waitForRequest(/\/timesheets\/[^/]+\/history/, 8000);
		save.click();
		const saved = await waitFor(() => !save.isConnected || !isVisible(save), 8000);
		if (!saved) return { ok: false, reason: `${date}: Save did not complete, check the panel for errors` };
		if (!(await refreshed)) log(`${date}: no refresh seen after save`);
		await sleep(300); // let the panel redraw from that response
		return { ok: true };
	}

	async function fillDay(date, dayEntries, retried = false) {
		if (!(await openDay(date))) return { ok: false, reason: `${date}: day not found on this page` };
		// Days that already have entries open read-only. Leave them alone rather than risk overwriting.
		// On a retry the day was empty when we started, so any entries now are our own restored drafts.
		if (!retried && !buttonByText(findDayPanel(date), "add entry")) return { ok: true, skipped: true, reason: `${date}: already has entries, skipped` };
		// HiBob often reloads the panel just after it opens (while the previous day's save settles), dropping
		// clicks and the unsaved draft. Nothing is saved before saveDay, so starting the day again is safe.
		const retry = async (result) => {
			if (retried) return result;
			log(`${date}: panel reloaded mid-fill, retrying the day`);
			await sleep(1000);
			return fillDay(date, dayEntries, true);
		};
		if (!(await addEmptyEntries(date, dayEntries.length))) return retry({ ok: false, reason: `${date}: could not add entries` });
		const cards = panelEntries(date);
		for (const [i, entry] of dayEntries.entries()) {
			const result = await fillEntry(cards[i], date, entry);
			// A card still attached means a real problem (e.g. task not found), not a reload: don't retry that.
			if (!result.ok) return cards[i].isConnected ? result : retry(result);
		}
		return saveDay(date);
	}

	const pageHasAnyDate = (entries) => entries.some((e) => textElements(document.body, isDayLabel(e.date)).length);

	async function fillWeek(entries) {
		const dates = [...new Set(entries.map((e) => e.date))];
		// A weekday is only unambiguous when the page shows one week (a monthly cycle lists several Mondays).
		const ambiguous = dates.find((d) => new Set(dayRows(d).map((el) => norm(el.textContent))).size > 1);
		if (ambiguous) return { ok: false, results: [{ date: ambiguous, ok: false, reason: `"${ambiguous}" matches more than one day on this page. Use dates (dd/mm/yyyy) instead.` }] };
		busy = true; // keeps the dialog auto-fill from grabbing the pickers we're filling
		const results = [];
		try {
			for (const date of dates) {
				const result = await fillDay(date, entries.filter((e) => e.date === date));
				log(date, result.ok ? result.reason || "filled" : result.reason);
				results.push({ date, ...result });
				// An unsaved day would block switching to the next one, so stop rather than lose track.
				if (!result.ok) break;
			}
		} finally {
			busy = false;
		}
		return { ok: results.every((r) => r.ok), results };
	}

	chrome.storage.sync.get("autofillModal").then(({ autofillModal }) => setWatching(!!autofillModal));

	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === "sync" && "autofillModal" in changes) setWatching(!!changes.autofillModal.newValue);
	});

	chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
		if (msg?.type === "FILL_HIBOB") {
			settings(msg)
				.then((values) => fill(findPickerDialog() || document.body, values))
				.then(sendResponse, (e) => sendResponse({ ok: false, reason: String(e) }));
			return true;
		}
		// Only the frame showing the timesheet answers, so the popup gets the real result.
		if (msg?.type === "FILL_WEEK" && Array.isArray(msg.entries) && pageHasAnyDate(msg.entries)) {
			fillWeek(msg.entries).then(sendResponse, (e) => sendResponse({ ok: false, results: [{ ok: false, reason: String(e) }] }));
			return true;
		}
	});
}
