const extensionApi = globalThis.browser ?? globalThis.chrome;

if (extensionApi.sidePanel) {
  extensionApi.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
} else if (extensionApi.action && extensionApi.sidebarAction) {
  extensionApi.action.onClicked.addListener(() => {
    extensionApi.sidebarAction.open().catch((error) => {
      console.error('Could not open Tab Companion sidebar:', error);
    });
  });
}