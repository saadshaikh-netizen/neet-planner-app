const $ = id => document.getElementById(id);

const subjects = {
  Biology: {
    High: ['Molecular Basis of Inheritance', 'Principles of Inheritance and Variation', 'Sexual Reproduction in Flowering Plants', 'Human Reproduction', 'Reproductive Health', 'Biotechnology: Principles and Processes', 'Biotechnology and its Applications', 'Human Health and Disease', 'Cell: The Unit of Life', 'Cell Cycle and Cell Division', 'Biomolecules', 'Ecosystem', 'Organisms and Populations', 'Animal Kingdom', 'Human Physiology'],
    Moderate: ['Plant Kingdom', 'Biological Classification', 'Morphology of Flowering Plants', 'Anatomy of Flowering Plants', 'Structural Organisation in Animals', 'Photosynthesis in Higher Plants', 'Respiration in Plants', 'Plant Growth and Development', 'Evolution', 'Microbes in Human Welfare', 'Biodiversity and Conservation'],
    Quick: ['The Living World', 'NCERT diagrams, tables, examples and remaining syllabus']
  },
  Physics: {
    High: ['Current Electricity', 'Electrostatic Potential and Capacitance', 'Moving Charges and Magnetism', 'Electromagnetic Induction', 'Alternating Current', 'Ray Optics and Optical Instruments', 'Dual Nature of Radiation and Matter', 'Atoms', 'Nuclei', 'Semiconductor Electronics', 'Units and Measurements', 'Laws of Motion', 'Work, Energy and Power', 'Thermodynamics', 'Gravitation'],
    Moderate: ['Motion in a Straight Line', 'Motion in a Plane', 'System of Particles and Rotational Motion', 'Mechanical Properties of Solids', 'Mechanical Properties of Fluids', 'Thermal Properties of Matter', 'Kinetic Theory', 'Oscillations', 'Waves', 'Electric Charges and Fields', 'Electromagnetic Waves'],
    Quick: ['Experimental Skills', 'Short formula topics and remaining official syllabus']
  },
  Chemistry: {
    High: ['Chemical Bonding and Molecular Structure', 'Coordination Compounds', 'Organic Chemistry: Basic Principles (GOC)', 'Aldehydes, Ketones and Carboxylic Acids', 'Amines', 'Chemical Kinetics', 'Electrochemistry', 'Solutions', 'Equilibrium', 'Biomolecules', 'd- and f-Block Elements', 'Thermodynamics', 'Atomic Structure'],
    Moderate: ['Some Basic Concepts of Chemistry (Mole Concept)', 'Classification and Periodicity', 'Redox Reactions', 'p-Block Elements', 'Hydrocarbons', 'Haloalkanes and Haloarenes', 'Alcohols, Phenols and Ethers', 'Practical Chemistry'],
    Quick: ['Short factual topics, practical observations and remaining syllabus']
  }
};

const phases = [
  ['High priority', '29 Nov–31 Dec 2026', '33 days', 'Focus high-priority chapters in all subjects.'],
  ['High + moderate', '1 Jan–31 Jan 2027', '31 days', 'Finish high priority and begin moderate chapters.'],
  ['Finish syllabus', '1 Feb–15 Mar 2027', '43 days', 'Complete remaining chapters; do not permanently skip any.'],
  ['Revision 1', '16 Mar–5 Apr 2027', '21 days', 'Detailed revision, NCERT and chapter-wise PYQs.'],
  ['Revision 2', '6 Apr–20 Apr 2027', '15 days', 'Rapid revision, mock tests and error notebook.'],
  ['Revision 3', '21 Apr–1 May 2027', '11 days', 'Final formulas, NCERT lines, diagrams and weak areas.']
];

const daily = [
  'Biology: Human Reproduction — NCERT reading',
  'Physics: Units and Measurements — concepts + formulas',
  'Chemistry: Mole Concept — basics',
  'Biology: 50 chapter MCQs',
  'Physics: 25 numerical questions',
  'Chemistry: 30 Mole Concept questions',
  'Night: revise today and update error notebook'
];

const revisions = [
  ['Revision 1', '16 Mar–5 Apr', ['Revise every chapter in detail', 'NCERT Biology and Inorganic Chemistry', 'Physics formulas and solved examples', 'Chapter-wise PYQs']],
  ['Revision 2', '6 Apr–20 Apr', ['Rapid revision of all subjects', 'Mixed MCQs and weak topics', 'Full mock tests with analysis']],
  ['Revision 3', '21 Apr–1 May', ['Biology NCERT line-by-line', 'Chemistry reactions, exceptions and formulas', 'Physics formula notebook', 'Diagrams, tables and error notebook']]
];

const testReviewItems = [
  'Review incorrect answers',
  'Mark guessed questions',
  'Revise related concepts',
  'Add repeated mistakes to error notebook',
  'Retry wrong questions in 3–7 days'
];

let progress = {}, username = '', userRole = 'student', currentUserId = null;
let tab = 'Today', subject = 'Biology', tests = [], connections = [];
let activeContact = null, chatMessages = [], lectures = [];
let pyqTests = [], activePyqTest = null, activePyqTestId = null;
let selectedPyqOption = null, pyqFeedback = '';

async function api(url, method = 'GET', body) {
  let r = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  let d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.error || 'Request failed');
  return d;
}

async function apiForm(url, formData) {
  const response = await fetch(url, { method: 'POST', body: formData });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'Upload failed.');
  return data;
}

function msg(t) { $('authmsg').textContent = t; }

async function loadMe() {
  try {
    let me = await api('/api/me');
    if (me.username) {
      username = me.username;
      userRole = me.role || 'student';
      currentUserId = me.id;
      $('auth').hidden = true;
      $('app').hidden = false;
      $('dashboard').hidden = false;
      $('who').textContent = username;
      tab = userRole === 'mentor' ? 'My Students' : 'Today';
      activeContact = null;
      chatMessages = [];
      pyqTests = [];
      activePyqTest = null;
      activePyqTestId = null;
      selectedPyqOption = null;
      pyqFeedback = '';
      if (userRole === 'student') {
        let d = await api('/api/progress');
        progress = d.progress || {};
        tests = Array.isArray(progress.tests) ? progress.tests : [];
      } else {
        progress = {};
        tests = [];
      }
      await refreshConnections();
      render();
      stats();
    } else showAuth();
  } catch (e) { showAuth(); }
}

function showAuth() {
  $('auth').hidden = false;
  $('app').hidden = true;
  $('dashboard').hidden = true;
}

$('login').onclick = async () => {
  try {
    let d = await api('/api/login', 'POST', { username: $('username').value.trim(), password: $('password').value });
    username = d.username;
    msg('');
    await loadMe();
  } catch (e) { msg(e.message); }
};

$('register').onclick = async () => {
  const enteredUsername = $('username').value.trim();
  const enteredPassword = $('password').value;
  if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(enteredUsername)) {
    msg('Choose a username with 3–24 letters, numbers, dots, underscores or hyphens.');
    return;
  }
  if (enteredPassword.length < 8 || enteredPassword.length > 72) {
    msg('Choose a password with 8–72 characters.');
    return;
  }
  try {
    let d = await api('/api/register', 'POST', { username: enteredUsername, password: enteredPassword, role: $('role').value });
    username = d.username;
    msg('');
    await loadMe();
  } catch (e) { msg(e.message); }
};

$('logout').onclick = async () => {
  try {
    await api('/api/logout', 'POST');
    username = '';
    userRole = 'student';
    currentUserId = null;
    progress = {};
    tests = [];
    connections = [];
    activeContact = null;
    showAuth();
  } catch (e) { alert(e.message); }
};

let saveTimer;
function setCheck(k, v) {
  progress[k] = v;
  stats();
  const snapshot = JSON.parse(JSON.stringify(progress));
  const studentId = userRole === 'mentor' && activeContact ? activeContact.id : null;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await saveProgress(snapshot, studentId); }
    catch (e) { alert('Could not save progress: ' + e.message); }
  }, 250);
}

function saveProgress(value = progress, studentId = null) {
  const url = userRole === 'mentor'
    ? `/api/mentor/students/${studentId}/progress`
    : '/api/progress';
  return api(url, 'PUT', { progress: value });
}

function check(k, t) {
  return `<label class="item"><input type="checkbox" data-key="${k}" ${progress[k] ? 'checked' : ''}><span>${t}</span></label>`;
}

// Fixed: Accurate count of checklist tasks only
function stats() {
  const total = daily.length + revisions.reduce((sum, r) => sum + r[2].length, 0) + testReviewItems.length;
  const n = Object.entries(progress).filter(([k, v]) =>
    (k.startsWith('day1_') || k.startsWith('rev_') || k.startsWith('testrev_')) && v === true
  ).length;
  $('counts').textContent = n + ' / ' + total;
  $('fill').value = total ? (n / total) * 100 : 0;
  $('percent').textContent = Math.round(total ? (n / total) * 100 : 0) + '% saved checklist progress';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function refreshConnections() {
  const data = await api('/api/connections');
  connections = data.connections;
  if (activeContact && !connections.some(c => c.status === 'accepted' && c.otherUserId === activeContact.id)) {
    activeContact = null;
  }
}

function acceptedContacts() {
  return connections.filter(c => c.status === 'accepted');
}

function renderContacts() {
  const contacts = acceptedContacts();
  if (!contacts.length) return '<p class="muted">No approved connections yet. Add a mentor or student and wait for them to approve.</p>';
  return `<div class="row">${contacts.map(c => `<button type="button" class="${activeContact && activeContact.id === c.otherUserId ? 'active' : ''}" data-contact-id="${c.otherUserId}" data-contact-name="${escapeHtml(c.username)}">${escapeHtml(c.username)} · ${escapeHtml(c.role)}</button>`).join('')}</div>`;
}

function renderConnectionSection() {
  const requests = connections.filter(c => c.status === 'pending');
  const requestHtml = requests.length ? requests.map(c => `<div class="item"><span>${c.isIncoming ? 'Request from' : 'Request sent to'} <b>${escapeHtml(c.username)}</b> (${escapeHtml(c.role)})</span>${c.isIncoming ? `<button type="button" data-respond="${c.id}" data-accept="true">Accept</button><button type="button" data-respond="${c.id}" data-accept="false">Decline</button>` : '<span class="muted">Waiting for approval</span>'}</div>`).join('') : '<p class="muted">No pending requests.</p>';
  return `<div class="card"><div class="row"><h2>${userRole === 'mentor' ? 'My students' : 'My mentor'}</h2><button type="button" id="refresh-connections">Refresh</button></div><p class="muted">Send a connection request by username. The other person must approve before sharing begins.</p><form id="connection-request-form" class="row"><label>Username<input id="connection-username" minlength="3" maxlength="24" required placeholder="${userRole === 'mentor' ? 'Student username' : 'Mentor username'}"></label><button class="primary" type="submit">Send request</button></form><p id="connection-msg" class="muted" aria-live="polite"></p></div><div class="card"><h2>Connected ${userRole === 'mentor' ? 'students' : 'mentors'}</h2>${renderContacts()}${userRole === 'mentor' && acceptedContacts().length ? '<p class="muted">Open a student record to view or update their checklist and mock tests.</p>' : ''}${userRole === 'mentor' ? acceptedContacts().map(c => `<button type="button" data-open-record="${c.otherUserId}" data-contact-name="${escapeHtml(c.username)}">Open ${escapeHtml(c.username)} record</button>`).join('') : ''}</div><div class="card"><h2>Connection requests</h2>${requestHtml}</div>`;
}

function renderChatSection() {
  const records = activeContact ? chatMessages.map(m => {
    const mine = m.senderId === currentUserId;
    return `<article class="message ${mine ? 'mine' : ''}"><b>${mine ? 'You' : escapeHtml(activeContact.username)}</b><p>${escapeHtml(m.message)}</p><small>${escapeHtml(m.createdAt)}</small></article>`;
  }).join('') : '';
  return `<div class="card"><h2>Chat with your ${userRole === 'mentor' ? 'student' : 'mentor'}</h2>${renderContacts()}${activeContact ? `<p>Conversation with <b>${escapeHtml(activeContact.username)}</b></p><button type="button" id="refresh-chat">Refresh messages</button><div class="messages">${records || '<p class="muted">No messages yet. Start the conversation below.</p>'}</div><form id="chat-form"><label>Message<textarea id="chat-message" maxlength="2000" rows="3" required placeholder="Write a message (up to 2000 characters)"></textarea></label><button class="primary" type="submit">Send</button></form>` : '<p class="muted">Choose an approved connection to open a private chat.</p>'}</div>`;
}

function renderLecturesSection() {
  const items = activeContact ? lectures.map(lecture => `<div class="item"><div><a href="${escapeHtml(lecture.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lecture.title)}</a><p class="muted">${userRole === 'student' ? `Shared by ${escapeHtml(lecture.mentor)}` : 'Shared by you'}</p></div></div>`).join('') : '';
  return `<div class="card"><h2>YouTube lectures</h2>${renderContacts()}${activeContact ? `<p>Lectures for <b>${escapeHtml(activeContact.username)}</b></p>${items || '<p class="muted">No lectures shared yet.</p>'}${userRole === 'mentor' ? `<form id="lecture-form"><label>Lecture title<input id="lecture-title" maxlength="120" required></label><label>YouTube link<input id="lecture-url" type="url" required placeholder="https://youtu.be/..."></label><button class="primary" type="submit">Share lecture</button></form>` : ''}` : '<p class="muted">Choose an approved connection to view or share lectures.</p>'}</div>`;
}

function getMessagesUrl() {
  const studentId = userRole === 'student' ? currentUserId : activeContact.id;
  const mentorId = userRole === 'mentor' ? currentUserId : activeContact.id;
  return `/api/students/${studentId}/mentors/${mentorId}/messages`;
}

async function refreshChat() {
  if (!activeContact) return;
  const response = await api(getMessagesUrl());
  chatMessages = response.messages;
  render();
}

async function refreshLectures() {
  if (!activeContact) return;
  const studentId = userRole === 'mentor' ? activeContact.id : currentUserId;
  const response = await api(`/api/students/${studentId}/lectures`);
  lectures = response.lectures.filter(lecture => userRole === 'mentor' || lecture.mentorId === activeContact.id);
  render();
}

async function refreshPyqTests() {
  if (userRole === 'student') {
    const response = await api('/api/pyq-tests');
    pyqTests = response.tests;
  } else if (activeContact) {
    const response = await api(`/api/mentor/students/${activeContact.id}/pyq-tests`);
    pyqTests = response.tests;
  } else {
    pyqTests = [];
  }
  render();
}

async function selectContact(id, name) {
  activeContact = { id, username: name };
  chatMessages = [];
  lectures = [];
  pyqTests = [];
  activePyqTest = null;
  activePyqTestId = null;
  render();
  try {
    if (tab === 'Chat') await refreshChat();
    if (tab === 'Lectures') await refreshLectures();
    if (tab === 'PYQ Tests') await refreshPyqTests();
  } catch (e) { alert(e.message); }
}

async function openStudentRecord(id, name) {
  activeContact = { id, username: name };
  try {
    const response = await api(`/api/mentor/students/${id}/progress`);
    progress = response.progress || {};
    tests = Array.isArray(progress.tests) ? progress.tests : [];
    tab = 'Track Record';
    trackerTab = 'Today';
    render();
    stats();
  } catch (e) { alert(e.message); }
}

let trackerTab = 'Today';

function renderPyqTestsSection() {
  if (userRole === 'mentor' && !activeContact) {
    return `<div class="card"><h2>PYQ MCQ tests</h2><p class="muted">Choose a connected student to upload and assign a test.</p>${renderContacts()}</div>`;
  }

  if (userRole === 'mentor') {
    const rows = pyqTests.length ? pyqTests.map(test => {
      const result = test.status === 'completed' ? `Completed · ${test.score} points`
        : test.status === 'in_progress' ? 'In progress' : 'Not started';
      return `<div class="item"><div><b>${escapeHtml(test.title)}</b><p class="muted">${test.questionCount} questions · ${escapeHtml(test.sourceFilename)} · ${result}</p></div></div>`;
    }).join('') : '<p class="muted">No PYQ tests assigned to this student yet.</p>';
    return `<div class="card"><h2>Assign PYQ test to ${escapeHtml(activeContact.username)}</h2><p class="muted">Upload a selectable-text PDF with numbered MCQs, four A–D options, and an “Answer Key” section. Scanned PDFs are not supported. No timer; scoring is +4 for correct and −1 for incorrect.</p><form id="pyq-upload-form"><label>Test title<input id="pyq-title" maxlength="120" required placeholder="e.g. NEET Biology PYQs"></label><label>Question PDF<input id="pyq-pdf" type="file" accept="application/pdf,.pdf" required></label><button class="primary" type="submit">Upload and assign</button></form><p id="pyq-upload-msg" class="muted" aria-live="polite"></p></div><div class="card"><div class="row"><h2>Assigned tests</h2><button type="button" id="refresh-pyq-tests">Refresh</button></div>${rows}</div>`;
  }

  if (activePyqTest) {
    if (activePyqTest.completed) {
      const review = activePyqTest.review.map((question, index) => {
        const selected = question.selectedIndex === null ? 'No answer' : `${'ABCD'[question.selectedIndex]}. ${question.options[question.selectedIndex]}`;
        const correct = `${'ABCD'[question.correctIndex]}. ${question.options[question.correctIndex]}`;
        return `<div class="item"><div><b>${index + 1}. ${escapeHtml(question.question)}</b><p>Your answer: ${escapeHtml(selected)}</p><p>Correct answer: ${escapeHtml(correct)}</p></div></div>`;
      }).join('');
      const correctCount = activePyqTest.review.filter(question => question.correct).length;
      return `<div class="card"><h2>${escapeHtml(activePyqTest.title)} · completed</h2><p><b>Score: ${activePyqTest.score}</b> points · ${correctCount}/${activePyqTest.total} correct</p><p class="muted">NEET marking: +4 correct, −1 incorrect. No time limit.</p><button type="button" id="back-to-pyq-tests">Back to tests</button></div><div class="card"><h2>Answer review</h2>${review}</div>`;
    }

    const question = activePyqTest.question;
    const choices = question.options.map((option, index) => `<label class="item pyq-option"><input type="radio" name="pyq-option" value="${index}" ${selectedPyqOption === index ? 'checked' : ''}><span><b>${'ABCD'[index]}.</b> ${escapeHtml(option)}</span></label>`).join('');
    return `<div class="card"><div class="row"><h2>${escapeHtml(activePyqTest.title)}</h2><button type="button" id="back-to-pyq-tests">Back to tests</button></div><p>Question ${activePyqTest.currentQuestion + 1} of ${activePyqTest.total} · Score: ${activePyqTest.score} · No time limit</p>${pyqFeedback ? `<p class="pyq-feedback">${escapeHtml(pyqFeedback)}</p>` : ''}<h3>${escapeHtml(question.question)}</h3><form id="pyq-answer-form">${choices}<button class="primary" type="submit" ${selectedPyqOption === null ? 'disabled' : ''}>Submit answer and continue</button></form></div>`;
  }

  const rows = pyqTests.length ? pyqTests.map(test => {
    const state = test.status === 'completed' ? `Completed · ${test.score} points`
      : test.status === 'in_progress' ? `In progress · question ${test.currentQuestion + 1} of ${test.questionCount}`
        : `Not started · ${test.questionCount} questions`;
    const action = test.status === 'completed' ? 'Review results' : test.status === 'in_progress' ? 'Resume test' : 'Start test';
    return `<div class="item"><div><b>${escapeHtml(test.title)}</b><p class="muted">From ${escapeHtml(test.mentor)} · ${state}</p></div><button type="button" class="primary" data-start-pyq-test="${test.id}">${action}</button></div>`;
  }).join('') : '<p class="muted">No PYQ tests assigned yet. Your mentor can upload one from the PYQ Tests section.</p>';
  return `<div class="card"><div class="row"><h2>Mentor-assigned PYQ tests</h2><button type="button" id="refresh-pyq-tests">Refresh</button></div><p class="muted">Untimed · +4 for a correct answer · −1 for an incorrect answer. Submit each answer to move to the next question.</p>${rows}</div>`;
}

async function startPyqTest(testId) {
  const test = await api(`/api/pyq-tests/${testId}`);
  activePyqTestId = Number(testId);
  activePyqTest = test;
  selectedPyqOption = null;
  pyqFeedback = '';
  render();
}

function render() {
  let out = '';
  let trackerHeader = '';
  let contentTab = tab;
  if (userRole === 'mentor') {
    if (tab === 'My Students') out = renderConnectionSection();
    if (tab === 'Track Record') {
      if (activeContact) {
        contentTab = trackerTab;
        trackerHeader = `<div class="card"><h2>${escapeHtml(activeContact.username)} · track record</h2><p class="muted">You can update this student's checklist and mock tests. Changes are saved to their account.</p><div class="row">${['Today', 'Date-wise', 'Chapters', 'Revision', 'Tests'].map(t => `<button type="button" class="${trackerTab === t ? 'active' : ''}" data-record-tab="${t}">${t}</button>`).join('')}</div></div>`;
        out = trackerHeader;
      } else {
        out = '<div class="card"><h2>Student track record</h2><p class="muted">Choose a connected student under My Students first.</p></div>';
      }
    }
    if (tab === 'Chat') out = renderChatSection();
    if (tab === 'Lectures') out = renderLecturesSection();
    if (tab === 'PYQ Tests') out = renderPyqTestsSection();
  } else {
    if (tab === 'Mentor') out = renderConnectionSection();
    if (tab === 'Chat') out = renderChatSection();
    if (tab === 'Lectures') out = renderLecturesSection();
    if (tab === 'PYQ Tests') out = renderPyqTestsSection();
  }
  if (contentTab === 'Today') {
    out = `<div class="card"><h2>Daily checklist · Day 1</h2><p class="muted">Starting 29 November 2026. Tick as you complete.</p>${daily.map((x, i) => check('day1_' + i, x)).join('')}<button id="reset">Reset Day 1</button></div><div class="card"><h2>Daily timetable</h2>${[['7–9 AM', 'Biology NCERT + MCQs'], ['9:30–11:30 AM', 'Physics concepts + numericals'], ['12–2 PM', 'Chemistry theory + questions'], ['3–4 PM', 'Biology second chapter / NCERT'], ['4:30–5:30 PM', 'Physics/Chemistry PYQs'], ['7–8 PM', 'Revision + error notebook']].map(x => `<p><b>${x[0]}</b> — ${x[1]}</p>`).join('')}<p class="muted">Adjust timings around your classes and sleep schedule.</p></div><div class="card"><h2>Weekly routine</h2><p>Mon–Fri: new chapters + MCQs</p><p>Saturday: backlog + weak topics + chapter test</p><p>Sunday: weekly test + analysis + revision</p></div>`;
  }
  if (contentTab === 'Date-wise') {
    out = `<div class="card"><h2>Preparation phases</h2>${phases.map((p, i) => `<div class="item"><span class="pill">${i + 1}</span><div><b>${p[0]}</b><p class="muted">${p[1]} · ${p[2]}</p>${p[3]}</div></div>`).join('')}</div>`;
  }
  if (contentTab === 'Chapters') {
    out = `<div class="card"><h2>Chapter priority</h2><p class="muted">Planning estimates only—not official guaranteed weightage. Confirm NTA's current syllabus.</p><div class="row">${Object.keys(subjects).map(s => `<button data-sub="${s}" class="${subject === s ? 'active' : ''}">${s}</button>`).join('')}</div>${Object.entries(subjects[subject]).map(([l, a]) => `<h3>${l} · ${a.length}</h3>${a.map(x => `<div class="item">${x}</div>`).join('')}`).join('')}</div>`;
  }
  if (contentTab === 'Revision') {
    out = revisions.map((r, i) => `<div class="card"><h2>${r[0]}</h2><p class="muted">${r[1]}</p>${r[2].map((x, j) => check('rev_' + i + '_' + j, x)).join('')}</div>`).join('');
  }
  if (contentTab === 'Tests') {
    out = `<div class="card"><h2>Mock test tracker</h2><div class="row"><label>Date <input id="td" type="date"></label><label>Score / 720 <input id="ts" type="number" min="0" max="720" placeholder="Score"></label><button id="add" class="primary">Add test</button></div><h3>Tests recorded: ${tests.length}</h3>${tests.map((t, i) => `<div class="item">${escapeHtml(t.date || 'No date')} · <b>${escapeHtml(t.score)}/720</b> <button data-remove="${i}">Remove</button></div>`).join('') || '<p class="muted">No tests recorded yet.</p>'}<h3>After-test review</h3>${testReviewItems.map((x, i) => check('testrev_' + i, x)).join('')}</div>`;
  }
  if (userRole === 'mentor' && tab === 'Track Record' && activeContact) out = trackerHeader + out;

  const navTabs = userRole === 'mentor'
    ? ['My Students', 'Track Record', 'Chat', 'Lectures', 'PYQ Tests']
    : ['Today', 'Date-wise', 'Chapters', 'Revision', 'Tests', 'Mentor', 'Chat', 'Lectures', 'PYQ Tests'];
  $('nav').innerHTML = navTabs.map(t => `<button class="${tab === t ? 'active' : ''}" data-tab="${t}">${t}</button>`).join('');
  $('stats').hidden = userRole === 'mentor' && (tab !== 'Track Record' || !activeContact);
  $('view').innerHTML = out;

  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    tab = b.dataset.tab;
    if (tab === 'My Students' || tab === 'Mentor') refreshConnections().then(render).catch(e => alert(e.message));
    else if (tab === 'PYQ Tests') refreshPyqTests().catch(e => alert(e.message));
    else {
      render();
      if (tab === 'Chat' && activeContact) refreshChat().catch(e => alert(e.message));
      if (tab === 'Lectures' && activeContact) refreshLectures().catch(e => alert(e.message));
    }
  });
  if ($('refresh-connections')) $('refresh-connections').onclick = () => refreshConnections().then(render).catch(e => alert(e.message));
  if ($('refresh-pyq-tests')) $('refresh-pyq-tests').onclick = () => refreshPyqTests().catch(e => alert(e.message));
  document.querySelectorAll('[data-start-pyq-test]').forEach(b => b.onclick = () => startPyqTest(Number(b.dataset.startPyqTest)).catch(e => alert(e.message)));
  document.querySelectorAll('[name="pyq-option"]').forEach(input => input.onchange = () => {
    selectedPyqOption = Number(input.value);
    const submit = $('pyq-answer-form').querySelector('button[type="submit"]');
    submit.disabled = false;
  });
  const pyqAnswerForm = $('pyq-answer-form');
  if (pyqAnswerForm) {
    pyqAnswerForm.onsubmit = async event => {
      event.preventDefault();
      if (selectedPyqOption === null || !activePyqTest || !activePyqTestId) return;
      try {
        const questionIndex = activePyqTest.currentQuestion;
        const result = await api(`/api/pyq-tests/${activePyqTestId}/answer`, 'POST', {
          questionIndex,
          selectedIndex: selectedPyqOption
        });
        pyqFeedback = result.correct
          ? `Question ${result.questionNumber}: correct (+4). Moving to the next question.`
          : `Question ${result.questionNumber}: incorrect (−1). Moving to the next question.`;
        activePyqTest = result.completed
          ? { ...activePyqTest, completed: true, score: result.score, review: result.review }
          : {
              ...activePyqTest,
              currentQuestion: questionIndex + 1,
              score: result.score,
              question: result.nextQuestion
            };
        selectedPyqOption = null;
        render();
      } catch (e) { alert(e.message); }
    };
  }
  if ($('back-to-pyq-tests')) $('back-to-pyq-tests').onclick = () => {
    activePyqTest = null;
    activePyqTestId = null;
    pyqFeedback = '';
    refreshPyqTests().catch(e => alert(e.message));
  };

  const pyqUploadForm = $('pyq-upload-form');
  if (pyqUploadForm) {
    pyqUploadForm.onsubmit = async event => {
      event.preventDefault();
      const file = $('pyq-pdf').files[0];
      if (!file) return;
      const formData = new FormData();
      formData.append('title', $('pyq-title').value);
      formData.append('pdf', file);
      try {
        const result = await apiForm(`/api/mentor/students/${activeContact.id}/pyq-tests`, formData);
        await refreshPyqTests();
        $('pyq-upload-msg').textContent = `Assigned ${result.questionCount} questions to ${activeContact.username}.`;
      } catch (e) { $('pyq-upload-msg').textContent = e.message; }
    };
  }
  document.querySelectorAll('[data-record-tab]').forEach(b => b.onclick = () => { trackerTab = b.dataset.recordTab; render(); });
  document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { subject = b.dataset.sub; render(); });
  document.querySelectorAll('[data-key]').forEach(b => b.onchange = () => setCheck(b.dataset.key, b.checked));
  document.querySelectorAll('[data-contact-id]').forEach(b => b.onclick = () => selectContact(Number(b.dataset.contactId), b.dataset.contactName));
  document.querySelectorAll('[data-open-record]').forEach(b => b.onclick = () => openStudentRecord(Number(b.dataset.openRecord), b.dataset.contactName));

  const requestForm = $('connection-request-form');
  if (requestForm) {
    requestForm.onsubmit = async event => {
      event.preventDefault();
      try {
        await api('/api/connections/request', 'POST', { username: $('connection-username').value.trim() });
        await refreshConnections();
        render();
      } catch (e) { $('connection-msg').textContent = e.message; }
    };
  }

  document.querySelectorAll('[data-respond]').forEach(b => b.onclick = async () => {
    try {
      await api(`/api/connections/${b.dataset.respond}/respond`, 'POST', { accept: b.dataset.accept === 'true' });
      await refreshConnections();
      render();
    } catch (e) { alert(e.message); }
  });

  const chatForm = $('chat-form');
  if (chatForm) {
    chatForm.onsubmit = async event => {
      event.preventDefault();
      try {
        await api(getMessagesUrl(), 'POST', { message: $('chat-message').value });
        await refreshChat();
      } catch (e) { alert(e.message); }
    };
  }
  if ($('refresh-chat')) $('refresh-chat').onclick = () => refreshChat().catch(e => alert(e.message));

  const lectureForm = $('lecture-form');
  if (lectureForm) {
    lectureForm.onsubmit = async event => {
      event.preventDefault();
      try {
        await api(`/api/mentor/students/${activeContact.id}/lectures`, 'POST', {
          title: $('lecture-title').value,
          url: $('lecture-url').value
        });
        await refreshLectures();
      } catch (e) { alert(e.message); }
    };
  }

  if ($('reset')) {
    $('reset').onclick = () => {
      daily.forEach((_, i) => delete progress['day1_' + i]);
      const snapshot = JSON.parse(JSON.stringify(progress));
      const studentId = userRole === 'mentor' && activeContact ? activeContact.id : null;
      render();
      stats();
      saveProgress(snapshot, studentId).catch(e => alert('Could not save progress: ' + e.message));
    };
  }

  if ($('add')) {
    $('add').onclick = () => {
      let score = Number($('ts').value);
      if ($('ts').value === '' || !Number.isFinite(score) || score < 0 || score > 720) {
        alert('Enter a score from 0 to 720');
        return;
      }
      tests.push({ date: $('td').value, score });
      progress.tests = tests;
      const snapshot = JSON.parse(JSON.stringify(progress));
      const studentId = userRole === 'mentor' && activeContact ? activeContact.id : null;
      saveProgress(snapshot, studentId).then(() => render()).catch(e => alert(e.message));
    };
  }

  document.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    tests.splice(+b.dataset.remove, 1);
    progress.tests = tests;
    const snapshot = JSON.parse(JSON.stringify(progress));
    const studentId = userRole === 'mentor' && activeContact ? activeContact.id : null;
    saveProgress(snapshot, studentId).then(render).catch(e => alert(e.message));
  });
}

async function start() {
  let target = new Date('2027-05-02T00:00:00+05:30');
  $('days').textContent = Math.max(0, Math.ceil((target - new Date()) / 86400000));
  await loadMe();
}

start();