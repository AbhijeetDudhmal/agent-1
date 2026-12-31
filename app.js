/* OmniAI frontend — chat, history, agent modes and responsive navigation */
const API_URL = window.OMNIAI_API_URL || 'http://127.0.0.1:8000';
const $ = (selector) => document.querySelector(selector);
const messageInput = $('#messageInput');
const sendButton = $('#sendButton');
const messagesContainer = $('#messagesContainer');
const welcomeScreen = $('#welcomeScreen');
const historyList = $('#historyList');
const newChatButton = $('#newChat');
const fileInput = $('#fileInput');
const uploadButton = $('#uploadButton');
const attachmentPreview = $('#attachmentPreview');
const agentButton = $('#agentButton');
const agentDropdown = $('#agentDropdown');
const selectedAgent = $('#selectedAgent');
const sidebar = $('#sidebar');
const menuButton = $('#menuButton');
const closeSidebar = $('#closeSidebar');
const pageTitle = $('#pageTitle');

const STORAGE_KEY = 'omniai_chats';
let chats = loadChats();
let currentChatId = null;
let selectedFiles = [];
let activeAgent = 'Auto Agent';
let activeController = null;
let lastRequest = null;

function loadChats() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter(c => c && c.id && Array.isArray(c.messages)) : [];
  } catch { return []; }
}
function saveChats() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(chats)); }
  catch (error) { console.error('Could not save chat history:', error); showToast('Storage is full. Delete some old conversations.'); }
}
function currentChat() { return chats.find(chat => chat.id === currentChatId) || null; }
function showToast(message) {
  let toast = $('#omniaiToast');
  if (!toast) { toast = document.createElement('div'); toast.id = 'omniaiToast'; toast.className = 'omniai-toast'; document.body.append(toast); }
  toast.textContent = message; toast.classList.add('visible');
  clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove('visible'), 2600);
}
function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function createNewChat() {
  if (activeController) activeController.abort();
  const chat = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), title: 'New Conversation', agent: activeAgent, messages: [], favorite: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  chats.unshift(chat); currentChatId = chat.id; saveChats();
  messagesContainer.replaceChildren(); messagesContainer.style.display = 'none'; welcomeScreen.style.display = 'block';
  messageInput.value = ''; messageInput.style.height = 'auto'; selectedFiles = []; renderAttachments(); renderHistory();
  closeMobileSidebar(); messageInput.focus();
}
function openChat(id) {
  const chat = chats.find(item => item.id === id); if (!chat) return;
  if (activeController) activeController.abort();
  currentChatId = id; activeAgent = chat.agent || 'Auto Agent'; selectedAgent.textContent = activeAgent;
  welcomeScreen.style.display = chat.messages.length ? 'none' : 'block';
  messagesContainer.style.display = chat.messages.length ? 'block' : 'none';
  messagesContainer.replaceChildren(); chat.messages.forEach(message => displayMessage(message.role, message.content, false));
  renderHistory(); closeMobileSidebar();
}
function renderHistory() {
  historyList.replaceChildren();
  if (!chats.length) { const empty = document.createElement('p'); empty.className = 'empty-history'; empty.textContent = 'No conversations yet'; historyList.append(empty); return; }
  chats.forEach(chat => {
    const item = document.createElement('div'); item.className = `history-item${chat.id === currentChatId ? ' active' : ''}`; item.dataset.chatId = chat.id;
    const open = document.createElement('button'); open.className = 'history-open'; open.type = 'button';
    const icon = document.createElement('i'); icon.dataset.lucide = chat.favorite ? 'star' : 'message-square';
    const title = document.createElement('span'); title.textContent = chat.title || 'New Conversation';
    open.append(icon, title); open.addEventListener('click', () => openChat(chat.id));
    const actions = document.createElement('div'); actions.className = 'history-actions';
    const rename = actionButton('pencil', 'Rename conversation', () => renameChat(chat.id));
    const favorite = actionButton(chat.favorite ? 'star-off' : 'star', chat.favorite ? 'Remove favorite' : 'Add favorite', () => toggleFavorite(chat.id));
    const remove = actionButton('trash-2', 'Delete conversation', () => deleteChat(chat.id));
    actions.append(favorite, rename, remove); item.append(open, actions); historyList.append(item);
  });
  if (window.lucide) lucide.createIcons();
}
function actionButton(iconName, label, callback) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'history-action'; button.title = label; button.setAttribute('aria-label', label);
  const icon = document.createElement('i'); icon.dataset.lucide = iconName; button.append(icon); button.addEventListener('click', event => { event.stopPropagation(); callback(); }); return button;
}
function renameChat(id) {
  const chat = chats.find(c => c.id === id); if (!chat) return;
  const title = prompt('Rename conversation:', chat.title); if (title === null) return;
  const clean = title.trim().slice(0, 70); if (!clean) return showToast('Conversation title cannot be empty.');
  chat.title = clean; chat.updatedAt = new Date().toISOString(); saveChats(); renderHistory();
}
function toggleFavorite(id) { const chat = chats.find(c => c.id === id); if (!chat) return; chat.favorite = !chat.favorite; saveChats(); renderHistory(); showToast(chat.favorite ? 'Added to favorites' : 'Removed from favorites'); }
function deleteChat(id) {
  const chat = chats.find(c => c.id === id); if (!chat) return;
  if (!confirm(`Delete “${chat.title}”? This cannot be undone.`)) return;
  if (id === currentChatId && activeController) activeController.abort();
  chats = chats.filter(c => c.id !== id); if (currentChatId === id) { currentChatId = null; messagesContainer.replaceChildren(); messagesContainer.style.display = 'none'; welcomeScreen.style.display = 'block'; }
  saveChats(); renderHistory();
}
function renderMarkdown(content) {
  const raw = window.marked ? marked.parse(String(content || '')) : escapeHTML(content).replace(/\n/g, '<br>');
  return window.DOMPurify ? DOMPurify.sanitize(raw) : escapeHTML(content).replace(/\n/g, '<br>');
}
function enhanceCodeBlocks(container) {
  container.querySelectorAll('pre').forEach(pre => {
    if (pre.dataset.enhanced === 'true') return;
    pre.dataset.enhanced = 'true';
    const code = pre.querySelector('code');
    if (code && window.hljs) {
      const languageClass = [...code.classList].find(name => name.startsWith('language-'));
      if (languageClass) {
        const language = languageClass.replace('language-', '');
        if (hljs.getLanguage(language)) hljs.highlightElement(code);
      } else hljs.highlightElement(code);
    }
    const toolbar = document.createElement('div');
    toolbar.className = 'code-toolbar';
    const label = document.createElement('span');
    label.textContent = code ? (([...code.classList].find(c => c.startsWith('language-')) || '').replace('language-', '') || 'Code') : 'Code';
    const copy = document.createElement('button');
    copy.type = 'button'; copy.className = 'code-copy'; copy.innerHTML = '<i data-lucide="copy"></i><span>Copy code</span>';
    copy.addEventListener('click', async () => {
      await copyText(code ? code.innerText : pre.innerText);
      copy.querySelector('span').textContent = 'Copied';
      setTimeout(() => { if (copy.isConnected) copy.querySelector('span').textContent = 'Copy code'; }, 1400);
    });
    toolbar.append(label, copy); pre.prepend(toolbar);
  });
  if (window.lucide) lucide.createIcons();
}
function addMessageTimestamp(message, date = new Date()) {
  const stamp = document.createElement('time'); stamp.className = 'message-timestamp';
  stamp.dateTime = date.toISOString();
  stamp.textContent = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return stamp;
}
function displayMessage(role, content, scroll = true) {
  const message = document.createElement('article'); message.className = `message ${role}`;
  const avatar = document.createElement('div'); avatar.className = 'message-avatar';
  const avatarIcon = document.createElement('i'); avatarIcon.dataset.lucide = role === 'user' ? 'user-round' : 'orbit'; avatar.append(avatarIcon);
  const body = document.createElement('div'); body.className = 'message-content';
  const heading = document.createElement('div'); heading.className = 'message-heading'; heading.textContent = role === 'user' ? 'You' : 'OmniAI';
  const text = document.createElement('div'); text.className = 'message-text'; text.innerHTML = renderMarkdown(content);
  body.append(heading, text);
  body.append(addMessageTimestamp(message.dataset.createdAt ? new Date(message.dataset.createdAt) : new Date()));
  enhanceCodeBlocks(text);
  if (role === 'assistant') {
    const tools = document.createElement('div'); tools.className = 'message-tools';
    tools.append(actionButton('copy', 'Copy response', () => copyText(content)));
    tools.append(actionButton('refresh-cw', 'Regenerate response', regenerateLastResponse));
    body.append(tools);
  }
  message.append(avatar, body); messagesContainer.append(message);
  if (window.renderMathInElement) { try { renderMathInElement(text, { delimiters: [{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false},{left:'\\[',right:'\\]',display:true},{left:'\\(',right:'\\)',display:false}], throwOnError:false }); } catch (e) { console.warn('Math rendering skipped', e); } }
  if (window.lucide) lucide.createIcons();
  if (scroll) messagesContainer.scrollTop = messagesContainer.scrollHeight;
}
async function copyText(value) { try { await navigator.clipboard.writeText(value); showToast('Copied to clipboard'); } catch { showToast('Clipboard access was blocked by your browser'); } }
function createStreamingAssistantMessage() {
  const message = document.createElement('article');
  message.className = 'message assistant streaming-message';
  const avatar = document.createElement('div'); avatar.className = 'message-avatar';
  const avatarIcon = document.createElement('i'); avatarIcon.dataset.lucide = 'orbit'; avatar.append(avatarIcon);
  const body = document.createElement('div'); body.className = 'message-content';
  const heading = document.createElement('div'); heading.className = 'message-heading'; heading.textContent = 'OmniAI';
  const text = document.createElement('div'); text.className = 'message-text streaming-text';
  const cursor = document.createElement('span'); cursor.className = 'streaming-cursor'; cursor.setAttribute('aria-hidden', 'true');
  text.append(cursor); body.append(heading, text, addMessageTimestamp(message.dataset.createdAt ? new Date(message.dataset.createdAt) : new Date())); message.append(avatar, body); messagesContainer.append(message);
  if (window.lucide) lucide.createIcons();
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  return { message, body, text, cursor };
}
function updateStreamingMessage(stream, content) {
  stream.text.innerHTML = renderMarkdown(content);
  enhanceCodeBlocks(stream.text);
  stream.text.append(stream.cursor);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}
function finishStreamingMessage(stream, content) {
  stream.cursor.remove();
  stream.text.innerHTML = renderMarkdown(content || 'I could not generate a response.');
  const tools = document.createElement('div'); tools.className = 'message-tools';
  tools.append(actionButton('copy', 'Copy response', () => copyText(content)));
  tools.append(actionButton('refresh-cw', 'Regenerate response', regenerateLastResponse));
  stream.body.append(tools);
  enhanceCodeBlocks(stream.text);
  if (window.renderMathInElement) {
    try { renderMathInElement(stream.text, { delimiters: [{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false},{left:'\\[',right:'\\]',display:true},{left:'\\(',right:'\\)',display:false}], throwOnError:false }); }
    catch (error) { console.warn('Math rendering skipped', error); }
  }
  stream.message.classList.remove('streaming-message');
  if (window.lucide) lucide.createIcons();
}
function setBusy(busy) {
  sendButton.disabled = false;
  sendButton.innerHTML = busy ? '<i data-lucide="square"></i>' : '<i data-lucide="arrow-up"></i>';
  sendButton.title = busy ? 'Stop generating' : 'Send message';
  sendButton.setAttribute('aria-label', busy ? 'Stop generating' : 'Send message');
  sendButton.classList.toggle('stop-mode', busy);
  if (window.lucide) lucide.createIcons();
}
async function readStreamingResponse(response, onDelta, signal) {
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || errorData.message || `Request failed (${response.status})`);
  }
  if (!response.body) throw new Error('Streaming is not supported by this browser. Try a recent version of Chrome or Edge.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    while (!finished) {
      if (signal.aborted) throw new DOMException('Generation stopped', 'AbortError');
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';
      for (const eventBlock of events) {
        const dataLine = eventBlock.split(/\r?\n/).find(line => line.startsWith('data:'));
        if (!dataLine) continue;
        let payload;
        try { payload = JSON.parse(dataLine.slice(5).trim()); }
        catch { continue; }
        if (payload.type === 'delta' && payload.content) onDelta(payload.content);
        else if (payload.type === 'error') throw new Error(payload.message || 'The AI stream failed.');
        else if (payload.type === 'done') { finished = true; break; }
      }
    }
    buffer += decoder.decode();
    if (!finished && buffer.trim()) {
      const dataLine = buffer.split(/\r?\n/).find(line => line.startsWith('data:'));
      if (dataLine) {
        const payload = JSON.parse(dataLine.slice(5).trim());
        if (payload.type === 'error') throw new Error(payload.message || 'The AI stream failed.');
        if (payload.type === 'delta' && payload.content) onDelta(payload.content);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
function regenerateLastResponse() {
  const chat = currentChat();
  if (!chat || activeController) return;
  // Remove the previous assistant answer and its user prompt; sendMessage will add the prompt once.
  while (chat.messages.length && chat.messages[chat.messages.length - 1].role === 'assistant') chat.messages.pop();
  const lastUserIndex = chat.messages.map(m => m.role).lastIndexOf('user');
  if (lastUserIndex < 0) return showToast('There is no prompt to regenerate.');
  const previousPrompt = chat.messages[lastUserIndex].content;
  chat.messages.splice(lastUserIndex);
  saveChats();
  messagesContainer.replaceChildren();
  chat.messages.forEach(m => displayMessage(m.role, m.content, false));
  messageInput.value = previousPrompt;
  sendMessage();
}

async function sendMessage() {
  if (activeController) { activeController.abort(); return; }
  const text = messageInput.value.trim();
  if (!text && selectedFiles.length === 0) return;
  if (!currentChatId) createNewChat();
  const chat = currentChat(); if (!chat) return;
  const userContent = text || `Please analyze ${selectedFiles.map(f => f.name).join(', ')}.`;
  const fileSnapshot = [...selectedFiles];
  chat.messages.push({ role: 'user', content: userContent, files: fileSnapshot.map(f => f.name) });
  if (chat.messages.length === 1) chat.title = (text || fileSnapshot[0]?.name || 'New Conversation').slice(0, 38);
  chat.agent = activeAgent; chat.updatedAt = new Date().toISOString();
  welcomeScreen.style.display = 'none'; messagesContainer.style.display = 'block';
  displayMessage('user', userContent + (fileSnapshot.length ? `\n\n_Attachments: ${fileSnapshot.map(f => f.name).join(', ')}_` : ''));
  messageInput.value = ''; messageInput.style.height = 'auto'; selectedFiles = []; renderAttachments(); saveChats(); renderHistory();
  setBusy(true); activeController = new AbortController();
  const controller = activeController;
  let stream = null;
  let answer = '';
  lastRequest = { chatId: chat.id, message: userContent, agent: activeAgent };
  try {
    const form = new FormData(); form.append('message', userContent); form.append('agent', activeAgent);
    form.append('history', JSON.stringify(chat.messages.slice(0, -1).filter(m => ['user','assistant'].includes(m.role)).slice(-16)));
    fileSnapshot.forEach(file => form.append('files', file, file.name));
    const response = await fetch(`${API_URL}/api/chat`, { method: 'POST', body: form, signal: controller.signal });
    stream = createStreamingAssistantMessage();
    await readStreamingResponse(response, delta => {
      answer += delta;
      updateStreamingMessage(stream, answer);
    }, controller.signal);
    if (!answer.trim()) throw new Error('The model returned an empty response. Check the backend terminal for details.');
    finishStreamingMessage(stream, answer);
    const latest = chats.find(c => c.id === chat.id);
    if (latest) { latest.messages.push({ role: 'assistant', content: answer }); latest.updatedAt = new Date().toISOString(); saveChats(); }
  } catch (error) {
    if (error.name === 'AbortError') {
      if (stream && answer.trim()) {
        finishStreamingMessage(stream, answer + '\n\n_Generation stopped._');
        const latest = chats.find(c => c.id === chat.id);
        if (latest) { latest.messages.push({ role: 'assistant', content: answer + '\n\n_Generation stopped._' }); saveChats(); }
      } else stream?.message.remove();
      showToast('Generation stopped');
    } else {
      console.error('OmniAI streaming request failed:', error);
      if (stream) stream.message.remove();
      displayMessage('assistant', `**I couldn't complete that request.**\n\n${error.message}\n\nCheck the backend terminal for more details.`);
    }
  } finally {
    if (activeController === controller) activeController = null;
    setBusy(false); messageInput.focus();
  }
}
function renderAttachments() {
  attachmentPreview.replaceChildren();
  selectedFiles.forEach((file, index) => {
    const chip = document.createElement('div'); chip.className = 'file-chip';
    const icon = document.createElement('i'); icon.dataset.lucide = 'file';
    const name = document.createElement('span'); name.textContent = file.name;
    const remove = actionButton('x', `Remove ${file.name}`, () => { selectedFiles.splice(index, 1); renderAttachments(); });
    chip.append(icon, name, remove); attachmentPreview.append(chip);
  }); if (window.lucide) lucide.createIcons();
}
function closeMobileSidebar() { sidebar.classList.remove('open'); $('#sidebarBackdrop')?.classList.remove('visible'); }
function toggleSidebar() { sidebar.classList.toggle('open'); $('#sidebarBackdrop')?.classList.toggle('visible', sidebar.classList.contains('open')); }

sendButton.addEventListener('click', sendMessage);
messageInput.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); sendMessage(); } });
messageInput.addEventListener('input', () => { messageInput.style.height = 'auto'; messageInput.style.height = `${Math.min(messageInput.scrollHeight, 180)}px`; });
newChatButton.addEventListener('click', createNewChat);
document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); createNewChat(); } if (event.key === 'Escape') { closeMobileSidebar(); agentDropdown.classList.remove('show'); } });
document.querySelectorAll('[data-prompt]').forEach(button => button.addEventListener('click', () => { messageInput.value = button.dataset.prompt; sendMessage(); }));
agentButton.addEventListener('click', event => { event.stopPropagation(); agentDropdown.classList.toggle('show'); });
document.querySelectorAll('[data-agent]').forEach(button => button.addEventListener('click', () => { activeAgent = button.dataset.agent; selectedAgent.textContent = activeAgent; agentDropdown.classList.remove('show'); }));
document.addEventListener('click', event => { if (!event.target.closest('.agent-dropdown')) agentDropdown.classList.remove('show'); });
uploadButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const incoming = Array.from(fileInput.files || []); const maxBytes = 15 * 1024 * 1024;
  incoming.forEach(file => { if (file.size > maxBytes) showToast(`${file.name} exceeds the 15 MB limit.`); else if (!selectedFiles.some(f => f.name === file.name && f.size === file.size)) selectedFiles.push(file); });
  renderAttachments(); fileInput.value = '';
});
menuButton?.addEventListener('click', toggleSidebar); closeSidebar?.addEventListener('click', closeMobileSidebar); $('#sidebarBackdrop')?.addEventListener('click', closeMobileSidebar);
window.addEventListener('resize', () => { if (window.innerWidth > 760) closeMobileSidebar(); });

document.querySelectorAll('.nav-item[data-page]').forEach(item => item.addEventListener('click', event => {
  event.preventDefault(); const page = item.dataset.page; document.querySelectorAll('.nav-item[data-page]').forEach(nav => nav.classList.toggle('active', nav === item));
  const titles = { chat:'AI Assistant', agents:'AI Agents', documents:'My Documents', research:'Research', settings:'Settings' }; pageTitle.textContent = titles[page] || 'Workspace'; closeMobileSidebar();
  if (page === 'chat') { if (currentChatId) openChat(currentChatId); else { welcomeScreen.style.display = 'block'; messagesContainer.style.display = 'none'; } }
  else { welcomeScreen.style.display = 'none'; messagesContainer.style.display = 'block'; messagesContainer.replaceChildren();
    const descriptions = { agents:'Choose Auto, Study, Coding or Research mode from the agent selector beside the message box.', documents:'Attach a PDF, DOCX, TXT or CSV file to a conversation to ask OmniAI to analyze its contents.', research:'Select Research Agent to use a research-focused response style. Live web search is not connected yet.', settings:'Your conversations are currently stored in this browser. API configuration is managed in backend/.env.' };
    displayMessage('assistant', `## ${titles[page]}\n\n${descriptions[page] || ''}`, false);
  }
}));

renderHistory(); if (window.lucide) lucide.createIcons();
console.info('OmniAI frontend initialized');
