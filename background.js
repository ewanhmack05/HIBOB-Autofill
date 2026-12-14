// Context menu, hotkey and the popup's Fill Now all ask the active HiBob tab to fill, injecting content.js if it isn't there yet.
const menus = chrome.menus || chrome.contextMenus;

function requestFill(tabId, message = { type: "FILL_HIBOB" }) {
	chrome.tabs.sendMessage(tabId, message, async () => {
		if (!chrome.runtime.lastError?.message?.includes("Receiving end does not exist")) return;
		try {
			await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
			chrome.tabs.sendMessage(tabId, message);
		} catch (e) {
			console.warn("[HiBob Autofill] could not inject content.js", e);
		}
	});
}

chrome.runtime.onInstalled.addListener(() => {
	menus?.create({
		id: "fill-hibob",
		title: "Fill HiBob Project",
		contexts: ["all"],
		documentUrlPatterns: ["https://*.hibob.com/*", "https://hibob.com/*"],
	});
});

menus?.onClicked.addListener((info, tab) => {
	if (info.menuItemId === "fill-hibob" && tab?.id) requestFill(tab.id);
});

chrome.commands?.onCommand.addListener(async (command) => {
	if (command !== "fill-hibob") return;
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	if (tab?.id) requestFill(tab.id);
});

// The popup closes as soon as Fill Now is clicked, so it hands the fill to this worker, which outlives it.
chrome.runtime.onMessage.addListener((msg) => {
	if (msg?.type !== "FILL_ACTIVE_TAB") return;
	chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => {
		if (tab?.id) requestFill(tab.id, { ...msg.fill, type: "FILL_HIBOB" });
	});
});
