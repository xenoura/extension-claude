# Tab Companion

A shared popup extension for Chrome and Firefox. The extension does not read saved passwords, browser history, cookies, or browser chrome. It only uses the current tab after the user presses a share button, and sends selected context only when a chat message is submitted.

## Build

Requires Node.js 18 or newer. From this directory, run:

```sh
npm run build
```

The build creates `dist/chrome` and `dist/firefox`.

## Install for testing

- Chrome: open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist/chrome`.
- Firefox: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `dist/firefox/manifest.json`.

Click the Tab Companion toolbar action while the target webpage is active. It opens the popup and grants temporary access needed for screenshots.

Use **Save screenshot** to download the visible tab as a PNG, or press **Alt+Shift+S** on a regular webpage. This screenshot is saved as-is, so form fields are not masked. Browser-internal and extension pages (including `about:debugging`) cannot be captured. The shortcut is configurable at `chrome://extensions/shortcuts` in Chrome and `about:addons` > **Manage Extension Shortcuts** in Firefox.

## Connect

Enter an OpenAI-compatible API base URL, the provider's API key, and a model available to that key. The default URL is `https://api.openai.com/v1`. The extension supports providers that implement the OpenAI Chat Completions API; providers with different APIs need a dedicated integration. Clicking **Use key** asks the browser for permission to contact that URL's host and checks the key at its `/models` endpoint. Only after permission is granted is the key sent to that host. The key is kept in memory only while the popup remains open and is never saved. API usage may incur provider charges.

The selected provider receives your messages and any page context or screenshot you choose to share. Use a provider and model that support image input if you want to send screenshots.

Use **Allow current tab** if the browser reports that tab access is missing. The first click identifies the current site; click the site-specific button shown next to request permission for that site. **Read page text** removes form controls and lets you review/edit the extracted text. **Capture & send** captures the visible webpage viewport, covers form fields, and immediately sends it to the configured provider along with any selected page text and the text in the composer. If the composer is empty, the extension asks the model to describe the screenshot. The screenshot does not include browser menus or other tabs. Some browser pages, such as extension-management pages, do not allow content access. Automatic field masking may miss sensitive information displayed as ordinary page text, so check the page before clicking **Capture & send**.

## Permissions

`scripting` is used only after you click a page-sharing button. The extension requests `tabs` permission so it can identify the active tab, then asks for host access to only that page's HTTP(S) origin before reading it. It queries only the active tab and does not read browsing history. Capturing a screenshot requires `activeTab`, which the browser grants when you click the extension's toolbar button or invoke its screenshot shortcut while the page is active. The `downloads` permission saves screenshots only after you choose **Save screenshot** or invoke the shortcut. Network access is requested for the configured provider host only when you click **Use key**. There is no background history collection or persistent credential storage.

Enable **diagnostic logs** in the popup to record permission, page-sharing, and API request outcomes for troubleshooting. Logs are opt-in, held in memory for the popup session, and can be downloaded by the user. They do not include API keys, chat text, page text, or screenshots; active site origins may appear.# extension-claude
