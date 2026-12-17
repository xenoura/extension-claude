const extensionApi = globalThis.browser ?? globalThis.chrome;
const apiKeyInput = document.querySelector('#api-key');
const apiUrlInput = document.querySelector('#api-url');
const modelInput = document.querySelector('#model');
const connectionStatus = document.querySelector('#connection-status');
const contextInput = document.querySelector('#page-context');
const imagePreviewWrap = document.querySelector('#image-preview-wrap');
const imagePreview = document.querySelector('#image-preview');
const messages = document.querySelector('#messages');
const promptInput = document.querySelector('#prompt');
const sendButton = document.querySelector('#send');
const diagnosticsToggle = document.querySelector('#diagnostics-enabled');
const diagnosticsPanel = document.querySelector('#diagnostics-panel');
const diagnosticsOutput = document.querySelector('#diagnostics-output');

let apiKey = '';
let apiBaseUrl = '';
let screenshotData = '';
let conversation = [];
let diagnosticsEnabled = false;
let diagnosticEntries = [];
let pendingHostPermission = null;

document.querySelector('#connect').addEventListener('click', connect);
apiUrlInput.addEventListener('input', clearConnection);
apiKeyInput.addEventListener('input', clearConnection);

document.querySelector('#read-tab').addEventListener('click', readActiveTab);
document.querySelector('#capture-tab').addEventListener('click', captureActiveTab);
document.querySelector('#save-screenshot').addEventListener('click', saveScreenshot);
document.querySelector('#allow-tab').addEventListener('click', allowActiveTab);
document.querySelector('#remove-image').addEventListener('click', clearScreenshot);
document.querySelector('#chat-form').addEventListener('submit', sendMessage);
diagnosticsToggle.addEventListener('change', toggleDiagnostics);
document.querySelector('#clear-diagnostics').addEventListener('click', clearDiagnostics);
document.querySelector('#download-diagnostics').addEventListener('click', downloadDiagnostics);

function toggleDiagnostics() {
  diagnosticsEnabled = diagnosticsToggle.checked;
  diagnosticsPanel.hidden = !diagnosticsEnabled;
  if (diagnosticsEnabled) recordDiagnostic('diagnostics_enabled');
}

function recordDiagnostic(event, details = {}) {
  if (!diagnosticsEnabled) return;
  diagnosticEntries.push({
    time: new Date().toISOString(),
    event,
    ...details
  });
  if (diagnosticEntries.length > 200) diagnosticEntries.shift();
  diagnosticsOutput.value = JSON.stringify(diagnosticEntries, null, 2);
  diagnosticsOutput.scrollTop = diagnosticsOutput.scrollHeight;
}

function clearDiagnostics() {
  diagnosticEntries = [];
  diagnosticsOutput.value = '';
  recordDiagnostic('logs_cleared');
}

function downloadDiagnostics() {
  const blob = new Blob([JSON.stringify(diagnosticEntries, null, 2)], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `tab-companion-diagnostics-${new Date().toISOString().replaceAll(':', '-')}.json`;
  link.click();
  URL.revokeObjectURL(objectUrl);
}

function diagnosticError(error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return message
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]+)\b/g, '[redacted key]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted token]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[url]')
    .slice(0, 300);
}

function clearConnection() {
  if (!apiKey && !apiBaseUrl) return;
  apiKey = '';
  apiBaseUrl = '';
  setStatus('Connection cleared because the provider URL or key changed. Click Use key to verify again.');
}

async function connect() {
  const key = apiKeyInput.value.trim();
  if (!key) {
    apiKey = '';
    apiBaseUrl = '';
    setStatus('Enter your provider API key first. The key is not saved.', true);
    apiKeyInput.focus();
    return;
  }

  let endpoint;
  try {
    const url = new URL(apiUrlInput.value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('Use an HTTPS API base URL without a username, password, query, or fragment.');
    }
    url.pathname = url.pathname.replace(/\/+$/, '');
    endpoint = url.toString().replace(/\/$/, '');
  } catch (error) {
    recordDiagnostic('provider_url_invalid', { error: diagnosticError(error) });
    setStatus(error.message || 'Enter a valid HTTPS API base URL.', true);
    apiUrlInput.focus();
    return;
  }

  const connectButton = document.querySelector('#connect');
  connectButton.disabled = true;
  sendButton.disabled = true;
  apiKey = '';
  apiBaseUrl = '';
  try {
    const origin = new URL(endpoint).origin;
    const originPattern = `${origin}/*`;
    recordDiagnostic('provider_permission_request_started', { origin });
    const permitted = await extensionApi.permissions.request({ origins: [originPattern] });
    recordDiagnostic('provider_permission_request_completed', { origin, granted: permitted });
    if (!permitted) throw new Error(`Permission was not granted for ${origin}.`);

    setStatus(`Checking the key with ${origin}...`);
    const response = await fetch(`${endpoint}/models`, {
      headers: { Authorization: `Bearer ${key}` }
    });
    recordDiagnostic('provider_validation_response', { status: response.status });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error?.message || `Provider rejected the key (${response.status}).`);
    }

    apiKey = key;
    apiBaseUrl = endpoint;
    apiKeyInput.value = '';
    conversation = [];
    messages.replaceChildren();
    const emptyState = document.createElement('p');
    emptyState.className = 'empty-state';
    emptyState.textContent = 'Ask a question, or share page context above when it helps.';
    messages.append(emptyState);
    setStatus('Key verified. It stays in memory only until this panel closes.');
    recordDiagnostic('provider_validation_succeeded');
  } catch (error) {
    apiKey = '';
    apiBaseUrl = '';
    recordDiagnostic('provider_validation_failed', { error: diagnosticError(error) });
    setStatus(error.message || 'Could not verify the key. Check the URL, key, and connection.', true);
  } finally {
    connectButton.disabled = false;
    sendButton.disabled = false;
  }
}

async function getActiveTab() {
  const tabs = await extensionApi.tabs.query({ active: true, currentWindow: true });
  const tab = Array.isArray(tabs) ? tabs[0] : undefined;
  if (!tab?.id) throw new Error('No active browser tab was found.');
  return tab;
}

async function requestTabAccess() {
  recordDiagnostic('tab_access_request_started');
  const granted = await extensionApi.permissions.request({ permissions: ['tabs'] });
  recordDiagnostic('tab_permissions_result', { granted });
  if (!granted) {
    throw new Error('Grant the browser-tabs permission in the prompt so the extension can identify the current site.');
  }

  const tab = await getActiveTab();
  if (!tab.url) {
    recordDiagnostic('active_tab_url_unavailable');
    throw new Error('The browser did not provide this tab URL. Open a normal website and try again.');
  }

  const url = new URL(tab.url);
  recordDiagnostic('active_tab_selected', { origin: url.origin });
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    recordDiagnostic('active_tab_scheme_unsupported', { protocol: url.protocol });
    throw new Error('Browser pages and extension pages cannot be shared. Open a regular website and try again.');
  }

  const hostPattern = `${url.protocol}//${url.hostname}/*`;
  const hostGranted = await extensionApi.permissions.contains({ origins: [hostPattern] });
  recordDiagnostic('page_host_permission_check', { origin: url.origin, granted: hostGranted });
  if (!hostGranted) {
    throw new Error(`Click Allow current tab, then click the site-specific button it displays to approve ${url.origin}.`);
  }
  return tab;
}

async function allowActiveTab() {
  const allowButton = document.querySelector('#allow-tab');
  if (pendingHostPermission) {
    const pending = pendingHostPermission;
    const permissionRequest = extensionApi.permissions.request({ origins: [pending.pattern] });
    recordDiagnostic('page_host_permission_request_started', { origin: pending.origin });
    allowButton.disabled = true;
    try {
      const granted = await permissionRequest;
      recordDiagnostic('page_host_permission_result', { origin: pending.origin, granted });
      if (!granted) throw new Error(`Access to ${pending.origin} was not granted.`);
      pendingHostPermission = null;
      allowButton.textContent = 'Allow current tab';
      setStatus(`Access granted for ${pending.origin}. You can now read or capture this tab.`);
    } catch (error) {
      recordDiagnostic('page_host_permission_failed', { origin: pending.origin, error: diagnosticError(error) });
      setStatus(error.message || 'Could not get access to this site.', true);
    } finally {
      allowButton.disabled = false;
    }
    return;
  }

  const permissionRequest = extensionApi.permissions.request({ permissions: ['tabs'] });
  allowButton.disabled = true;
  try {
    const granted = await permissionRequest;
    recordDiagnostic('tab_permissions_result', { granted });
    if (!granted) throw new Error('Grant the browser-tabs permission in the prompt so the extension can identify the current site.');

    const tab = await getActiveTab();
    if (!tab.url) throw new Error('The browser did not provide this tab URL. Open a normal website and try again.');
    const url = new URL(tab.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('Browser pages and extension pages cannot be shared. Open a regular website and try again.');
    }

    const pattern = `${url.protocol}//${url.hostname}/*`;
    const alreadyGranted = await extensionApi.permissions.contains({ origins: [pattern] });
    if (alreadyGranted) {
      pendingHostPermission = null;
      allowButton.textContent = 'Allow current tab';
      recordDiagnostic('page_host_permission_check', { origin: url.origin, granted: true });
      setStatus(`Access already granted for ${url.origin}. You can now read or capture this tab.`);
    } else {
      pendingHostPermission = { origin: url.origin, pattern };
      allowButton.textContent = `Grant ${url.hostname}`;
      recordDiagnostic('page_host_permission_pending', { origin: url.origin });
      setStatus(`Click “Grant ${url.hostname}” to approve access to this site.`);
    }
  } catch (error) {
    recordDiagnostic('allow_current_tab_failed', { error: diagnosticError(error) });
    setStatus(error.message || 'Could not get access to this tab.', true);
  } finally {
    allowButton.disabled = false;
  }
}

async function executeInActiveTab(tabId, func) {
  recordDiagnostic('page_script_injection_started');
  const results = await extensionApi.scripting.executeScript({
    target: { tabId },
    func
  });
  const result = Array.isArray(results) ? results[0]?.result : undefined;
  if (result == null) {
    throw new Error('This page did not return data. Switch to a regular website and try again.');
  }
  recordDiagnostic('page_script_injection_succeeded');
  return result;
}

async function readActiveTab() {
  setShareButtonsDisabled(true);
  recordDiagnostic('read_page_started');
  try {
    const tab = await requestTabAccess();
    const result = await executeInActiveTab(tab.id, () => {
      if (!document.body) return null;
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('input, textarea, select, [contenteditable="true"], script, style, noscript').forEach((node) => node.remove());
      return { title: document.title, text: clone.innerText || '' };
    });
    const text = result.text.trim().slice(0, 18000);
    contextInput.value = `Page: ${result.title}\n\n${text}`;
    recordDiagnostic('read_page_succeeded', { characters: text.length });
    if (!text) setStatus('No readable page text was found.', true);
  } catch (error) {
    recordDiagnostic('read_page_failed', { error: diagnosticError(error) });
    setStatus(error.message || 'Could not read this tab. Try a regular webpage.', true);
  } finally {
    setShareButtonsDisabled(false);
  }
}

async function captureActiveTab() {
  setShareButtonsDisabled(true);
  recordDiagnostic('capture_tab_started');
  try {
    const tab = await requestTabAccess();
    const dimensions = await executeInActiveTab(tab.id, () => {
      if (!document.documentElement) return null;
      return {
        width: window.innerWidth,
        height: window.innerHeight,
        fields: [...document.querySelectorAll('input, textarea, select, [contenteditable="true"]')]
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
          })
          .filter((rect) => rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight)
      };
    });
    const dataUrl = await extensionApi.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    screenshotData = await redactFields(dataUrl, dimensions);
    imagePreview.src = screenshotData;
    imagePreviewWrap.hidden = false;
    recordDiagnostic('capture_tab_succeeded');
    const screenshotPrompt = promptInput.value.trim() || 'Please describe this screenshot and help me understand what is shown.';
    setStatus('Screenshot captured. Sending it with your message to the configured provider.');
    await sendPrompt(screenshotPrompt, { clearScreenshotAfterSuccess: true });
  } catch (error) {
    recordDiagnostic('capture_tab_failed', { error: diagnosticError(error) });
    const message = /missing activetab permission/i.test(error.message || '')
      ? 'Click the Tab Companion toolbar icon while this webpage is active, then try capturing again.'
      : error.message || 'Could not capture this tab. Try a regular webpage.';
    setStatus(message, true);
  } finally {
    setShareButtonsDisabled(false);
  }
}

async function saveScreenshot() {
  const button = document.querySelector('#save-screenshot');
  button.disabled = true;
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'save-visible-screenshot' });
    if (!result?.ok) throw new Error(result?.error || 'Screenshot download failed.');
    setStatus('Screenshot download started.');
  } catch (error) {
    const message = error.message || 'Could not save this tab. Open a regular webpage and try again.';
    setStatus(message, true);
  } finally {
    button.disabled = false;
  }
}

async function redactFields(dataUrl, dimensions) {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const scaleX = canvas.width / dimensions.width;
  const scaleY = canvas.height / dimensions.height;
  context.fillStyle = '#111';
  for (const rect of dimensions.fields) {
    const left = Math.max(0, rect.left * scaleX);
    const top = Math.max(0, rect.top * scaleY);
    const right = Math.min(canvas.width, rect.right * scaleX);
    const bottom = Math.min(canvas.height, rect.bottom * scaleY);
    context.fillRect(left, top, right - left, bottom - top);
  }
  return canvas.toDataURL('image/jpeg', 0.78);
}

function clearScreenshot() {
  screenshotData = '';
  imagePreview.removeAttribute('src');
  imagePreviewWrap.hidden = true;
}

async function sendMessage(event) {
  event.preventDefault();
  await sendPrompt(promptInput.value.trim());
}

async function sendPrompt(prompt, { clearScreenshotAfterSuccess = false } = {}) {
  if (!prompt) return;
  if (!apiKey || !apiBaseUrl) {
    setStatus('Enter your provider URL and API key, then click Use key.', true);
    apiKeyInput.focus();
    return;
  }

  const context = contextInput.value.trim();
  const userContent = screenshotData
    ? [
        { type: 'text', text: context ? `${prompt}\n\nSelected page text:\n${context}` : prompt },
        { type: 'image_url', image_url: { url: screenshotData } }
      ]
    : context ? `${prompt}\n\nSelected page text:\n${context}` : prompt;

  appendMessage('user', prompt);
  promptInput.value = '';
  sendButton.disabled = true;

  const nextConversation = [...conversation, { role: 'user', content: userContent }];
  try {
    recordDiagnostic('chat_request_started');
    const response = await fetch(`${apiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model: modelInput.value.trim() || 'gpt-4o-mini', messages: nextConversation })
    });
    recordDiagnostic('chat_response_received', { status: response.status });
    const body = await response.text();
    let payload;
    try {
      payload = body ? JSON.parse(body) : null;
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const detail = payload?.error?.message || payload?.message || body.trim().slice(0, 600);
      throw new Error(detail || `Provider request failed (${response.status}).`);
    }
    const answer = payload.choices?.[0]?.message?.content;
    if (!answer) throw new Error('The model returned an empty response.');
    conversation = [...nextConversation, { role: 'assistant', content: answer }];
    appendMessage('assistant', answer);
    recordDiagnostic('chat_request_succeeded');
    setStatus('Ready. Context is only included when you choose to share it.');
    if (clearScreenshotAfterSuccess) clearScreenshot();
  } catch (error) {
    recordDiagnostic('chat_request_failed', { error: diagnosticError(error) });
    appendMessage('assistant error', error.message || 'The request could not be completed.');
    setStatus(error.message || 'The request could not be completed.', true);
  } finally {
    sendButton.disabled = false;
  }
}

function appendMessage(role, text) {
  messages.querySelector('.empty-state')?.remove();
  const message = document.createElement('div');
  message.className = `message ${role}`;
  message.textContent = text;
  messages.append(message);
  message.scrollIntoView({ block: 'nearest' });
}

function setStatus(text, isError = false) {
  connectionStatus.textContent = text;
  connectionStatus.dataset.error = String(isError);
}

function setShareButtonsDisabled(disabled) {
  document.querySelector('#read-tab').disabled = disabled;
  document.querySelector('#capture-tab').disabled = disabled;
  document.querySelector('#allow-tab').disabled = disabled;
}