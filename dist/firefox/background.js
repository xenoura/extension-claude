const extensionApi = globalThis.browser ?? globalThis.chrome;

async function saveVisibleScreenshot() {
  let image;
  try {
    image = await extensionApi.tabs.captureVisibleTab(undefined, { format: 'png' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not capture the active page. Browser and extension pages are restricted; open a regular website and reopen the extension from its toolbar icon. Browser error: ${reason}`);
  }
  const timestamp = new Date().toISOString().replaceAll(':', '-');
  await extensionApi.downloads.download({
    url: image,
    filename: `tab-companion-${timestamp}.png`,
    saveAs: true
  });
}

extensionApi.commands?.onCommand.addListener((command) => {
  if (command === 'save-screenshot') {
    saveVisibleScreenshot().catch((error) => {
      console.error('Could not save Tab Companion screenshot:', error);
    });
  }
});

extensionApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'save-visible-screenshot') return;
  saveVisibleScreenshot().then(
    () => sendResponse({ ok: true }),
    (error) => {
      console.error('Could not save Tab Companion screenshot:', error);
      sendResponse({ ok: false, error: error.message || 'Screenshot download failed.' });
    }
  );
  return true;
});