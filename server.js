const express = require('express');
const session = require('express-session');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const { PDFParse } = require('pdf-parse');
const path = require('path');
const fs = require('fs');
const { parsePyqQuestions } = require('./pyqParser');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET;

if (!SECRET || SECRET.length < 32) {
  console.error('Set SESSION_SECRET to a random secret of at least 32 characters.');
  process.exit(1);
}

const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'planner.sqlite'));
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'mentor')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS student_progress (
  student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  progress_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expire INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions(expire);
`);

if (!db.prepare('PRAGMA table_info(students)').all().some(column => column.name === 'role')) {
  db.exec("ALTER TABLE students ADD COLUMN role TEXT NOT NULL DEFAULT 'student'");
}
db.exec(`
CREATE TABLE IF NOT EXISTS connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (requester_id <> recipient_id),
  UNIQUE (requester_id, recipient_id)
);
CREATE TABLE IF NOT EXISTS mentor_lectures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  mentor_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mentor_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  mentor_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mentor_pyq_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  mentor_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source_filename TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS student_pyq_attempts (
  test_id INTEGER NOT NULL REFERENCES mentor_pyq_tests(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  current_question INTEGER NOT NULL DEFAULT 0,
  answers_json TEXT NOT NULL DEFAULT '[]',
  score INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  PRIMARY KEY (test_id, student_id)
);
CREATE INDEX IF NOT EXISTS connections_requester_idx ON connections(requester_id, status);
CREATE INDEX IF NOT EXISTS connections_recipient_idx ON connections(recipient_id, status);
CREATE INDEX IF NOT EXISTS mentor_lectures_pair_idx ON mentor_lectures(student_id, mentor_id);
CREATE INDEX IF NOT EXISTS mentor_messages_pair_idx ON mentor_messages(student_id, mentor_id, id);
CREATE INDEX IF NOT EXISTS mentor_pyq_tests_student_idx ON mentor_pyq_tests(student_id, mentor_id, id);
CREATE INDEX IF NOT EXISTS student_pyq_attempts_student_idx ON student_pyq_attempts(student_id, status);
`);

class SQLiteSessionStore extends session.Store {
  get(sid, cb) {
    try {
      const row = db.prepare('SELECT sess, expire FROM sessions WHERE sid=?').get(sid);
      if (!row || row.expire < Date.now()) {
        db.prepare('DELETE FROM sessions WHERE sid=?').run(sid);
        return cb(null, null);
      }
      cb(null, JSON.parse(row.sess));
    } catch (e) { cb(e); }
  }
  set(sid, sess, cb) {
    try {
      const expire = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
      db.prepare('INSERT INTO sessions(sid,sess,expire) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess,expire=excluded.expire')
        .run(sid, JSON.stringify(sess), expire);
      cb && cb(null);
    } catch (e) { cb && cb(e); }
  }
  destroy(sid, cb) {
    try { db.prepare('DELETE FROM sessions WHERE sid=?').run(sid); cb && cb(null); }
    catch (e) { cb && cb(e); }
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

const sessionStore = new SQLiteSessionStore();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      imgSrc: ["'self'", "data:"], connectSrc: ["'self'"], objectSrc: ["'none'"],
      upgradeInsecureRequests: null
    }
  }
}));
app.use(express.json({ limit: '100kb' }));
app.use(session({
  name: 'neet.sid',
  secret: SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

app.get('/healthz', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok' });
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if (path.extname(file.originalname).toLowerCase() !== '.pdf') {
      return callback(new Error('Choose a PDF file.'));
    }
    callback(null, true);
  }
});

function uploadPdf(req, res, next) {
  pdfUpload.single('pdf')(req, res, error => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'PDF must be 10 MB or smaller.' });
    }
    return res.status(400).json({ error: error.message || 'Could not receive the PDF upload.' });
  });
}

function requireAuth(req, res, next) {
  if (!req.session.studentId) return res.status(401).json({ error: 'Please log in.' });
  next();
}
function requireRole(role) {
  return (req, res, next) => {
    if (req.session.role !== role) return res.status(403).json({ error: 'This action is not available for your account type.' });
    next();
  };
}
function acceptedConnection(studentId, mentorId) {
  return db.prepare(`SELECT id FROM connections
    WHERE requester_id=? AND recipient_id=? AND status='accepted'
    OR requester_id=? AND recipient_id=? AND status='accepted'`)
    .get(studentId, mentorId, mentorId, studentId);
}
function requireMentorStudentAccess(req, res, next) {
  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId < 1 || !acceptedConnection(studentId, req.session.studentId)) {
    return res.status(403).json({ error: 'You do not have access to this student.' });
  }
  req.studentId = studentId;
  next();
}
function getStudentIdForConversation(req, res, next) {
  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId < 1) return res.status(400).json({ error: 'Invalid student.' });
  if (req.session.role === 'student' && req.session.studentId === studentId) {
    req.studentId = studentId;
    return next();
  }
  if (req.session.role === 'mentor' && acceptedConnection(studentId, req.session.studentId)) {
    req.studentId = studentId;
    return next();
  }
  return res.status(403).json({ error: 'You do not have access to this student.' });
}
function requireConversationPair(req, res, next) {
  const studentId = Number(req.params.studentId);
  const mentorId = Number(req.params.mentorId);
  if (!Number.isSafeInteger(studentId) || studentId < 1 || !Number.isSafeInteger(mentorId) || mentorId < 1) {
    return res.status(400).json({ error: 'Invalid conversation.' });
  }
  const isParticipant = req.session.role === 'student'
    ? req.session.studentId === studentId
    : req.session.role === 'mentor' && req.session.studentId === mentorId;
  if (!isParticipant || !acceptedConnection(studentId, mentorId)) {
    return res.status(403).json({ error: 'You do not have access to this conversation.' });
  }
  req.studentId = studentId;
  req.mentorId = mentorId;
  next();
}
function validUsername(u) { return typeof u === 'string' && /^[a-zA-Z0-9_.-]{3,24}$/.test(u); }
function validPassword(p) { return typeof p === 'string' && p.length >= 8 && p.length <= 72; }
function publicQuestion(question) {
  return { number: question.number, question: question.question, options: question.options };
}
function questionReview(questions, answers) {
  return questions.map((question, index) => ({
    ...publicQuestion(question),
    selectedIndex: answers[index]?.selectedIndex ?? null,
    correctIndex: question.correctIndex,
    correct: answers[index]?.correct ?? false
  }));
}

app.post('/api/register', authLimiter, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = req.body.password;
  const role = req.body.role;
  if (!validUsername(username)) {
    return res.status(400).json({ error: 'Username must be 3–24 characters: letters, numbers, dot, underscore or hyphen.' });
  }
  if (!validPassword(password)) {
    return res.status(400).json({ error: 'Password must be 8–72 characters.' });
  }
  if (role !== 'student' && role !== 'mentor') {
    return res.status(400).json({ error: 'Choose whether this account is for a student or mentor.' });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const info = db.prepare('INSERT INTO students(username,password_hash,role) VALUES(?,?,?)').run(username, hash, role);
    if (role === 'student') {
      db.prepare('INSERT INTO student_progress(student_id,progress_json) VALUES(?,?)').run(info.lastInsertRowid, '{}');
    }
    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: 'Could not start session.' });
      req.session.studentId = Number(info.lastInsertRowid);
      req.session.username = username;
      req.session.role = role;
      res.json({ username, role });
    });
  } catch (e) {
    if (String(e.code || e.message).includes('CONSTRAINT') || String(e.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }
    res.status(500).json({ error: 'Registration failed.' });
  }
});

app.post('/api/login', authLimiter, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = req.body.password;
  const user = db.prepare('SELECT id, username, password_hash, role FROM students WHERE username=? COLLATE NOCASE').get(username);
  if (!user || typeof password !== 'string' || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Could not start session.' });
    req.session.studentId = user.id;
    req.session.username = user.username;
    req.session.role = user.role || 'student';
    res.json({ username: user.username, role: user.role || 'student' });
  });
});

app.post('/api/logout', requireAuth, (req, res) => req.session.destroy(err => {
  res.clearCookie('neet.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  if (err) return res.status(500).json({ error: 'Logout failed.' });
  res.json({ ok: true });
}));

app.get('/api/me', (req, res) => {
  if (req.session.studentId && !req.session.role) {
    const user = db.prepare('SELECT role FROM students WHERE id=?').get(req.session.studentId);
    if (user) req.session.role = user.role || 'student';
  }
  res.json({
    username: req.session.username || null,
    role: req.session.role || null,
    id: req.session.studentId || null
  });
});

app.get('/api/progress', requireAuth, requireRole('student'), (req, res) => {
  const row = db.prepare('SELECT progress_json, updated_at FROM student_progress WHERE student_id=?').get(req.session.studentId);
  res.json({ progress: JSON.parse(row?.progress_json || '{}'), updatedAt: row?.updated_at || null });
});

app.put('/api/progress', requireAuth, requireRole('student'), (req, res) => {
  const progress = req.body && req.body.progress;
  if (!progress || typeof progress !== 'object' || Array.isArray(progress)) return res.status(400).json({ error: 'Progress must be an object.' });
  const json = JSON.stringify(progress);
  if (json.length > 80000) return res.status(413).json({ error: 'Progress is too large.' });
  db.prepare(`INSERT INTO student_progress(student_id,progress_json,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(student_id) DO UPDATE SET progress_json=excluded.progress_json,updated_at=CURRENT_TIMESTAMP`)
    .run(req.session.studentId, json);
  res.json({ ok: true });
});

app.get('/api/connections', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT c.id, c.requester_id, c.recipient_id, c.status,
      u.id AS other_user_id, u.username, u.role
    FROM connections c
    JOIN students u ON u.id = CASE WHEN c.requester_id=? THEN c.recipient_id ELSE c.requester_id END
    WHERE c.requester_id=? OR c.recipient_id=?
    ORDER BY c.created_at DESC, c.id DESC`)
    .all(req.session.studentId, req.session.studentId, req.session.studentId);
  res.json({ connections: rows.map(row => ({
    id: row.id,
    otherUserId: row.other_user_id,
    username: row.username,
    role: row.role,
    status: row.status,
    isIncoming: row.recipient_id === req.session.studentId
  })) });
});

app.post('/api/connections/request', requireAuth, (req, res) => {
  const username = String(req.body.username || '').trim();
  if (!validUsername(username)) return res.status(400).json({ error: 'Enter a valid mentor or student username.' });
  const target = db.prepare('SELECT id, username, role FROM students WHERE username=? COLLATE NOCASE').get(username);
  if (!target) return res.status(404).json({ error: 'No account found with that username.' });
  if (target.id === req.session.studentId) return res.status(400).json({ error: 'You cannot connect with your own account.' });
  if (target.role === req.session.role) return res.status(400).json({ error: 'A student can connect with a mentor, and a mentor with a student.' });

  const existing = db.prepare(`SELECT id, requester_id, recipient_id, status FROM connections
    WHERE (requester_id=? AND recipient_id=?) OR (requester_id=? AND recipient_id=?)`)
    .get(req.session.studentId, target.id, target.id, req.session.studentId);
  if (existing && existing.status === 'accepted') return res.status(409).json({ error: 'You are already connected.' });
  if (existing && existing.status === 'pending') {
    return res.status(409).json({
      error: existing.recipient_id === req.session.studentId
        ? 'This person already sent you a request. Accept or decline it below.'
        : 'Your connection request is still waiting for approval.'
    });
  }
  if (existing) {
    db.prepare(`UPDATE connections SET requester_id=?, recipient_id=?, status='pending', created_at=CURRENT_TIMESTAMP
      WHERE id=?`).run(req.session.studentId, target.id, existing.id);
  } else {
    db.prepare('INSERT INTO connections(requester_id,recipient_id) VALUES(?,?)').run(req.session.studentId, target.id);
  }
  res.json({ ok: true, username: target.username });
});

app.post('/api/connections/:id/respond', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || typeof req.body.accept !== 'boolean') {
    return res.status(400).json({ error: 'Choose whether to accept or decline this request.' });
  }
  const result = db.prepare(`UPDATE connections SET status=?, created_at=CURRENT_TIMESTAMP
    WHERE id=? AND recipient_id=? AND status='pending'`)
    .run(req.body.accept ? 'accepted' : 'declined', id, req.session.studentId);
  if (!result.changes) return res.status(404).json({ error: 'Connection request not found.' });
  res.json({ ok: true });
});

app.get('/api/mentor/students/:studentId/progress', requireAuth, requireRole('mentor'), (req, res) => {
  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId < 1 || !acceptedConnection(studentId, req.session.studentId)) {
    return res.status(403).json({ error: 'You do not have access to this student.' });
  }
  const row = db.prepare('SELECT progress_json, updated_at FROM student_progress WHERE student_id=?').get(studentId);
  res.json({ progress: JSON.parse(row?.progress_json || '{}'), updatedAt: row?.updated_at || null });
});

app.put('/api/mentor/students/:studentId/progress', requireAuth, requireRole('mentor'), (req, res) => {
  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId < 1 || !acceptedConnection(studentId, req.session.studentId)) {
    return res.status(403).json({ error: 'You do not have access to this student.' });
  }
  const progress = req.body && req.body.progress;
  if (!progress || typeof progress !== 'object' || Array.isArray(progress)) return res.status(400).json({ error: 'Progress must be an object.' });
  const json = JSON.stringify(progress);
  if (json.length > 80000) return res.status(413).json({ error: 'Progress is too large.' });
  db.prepare(`INSERT INTO student_progress(student_id,progress_json,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(student_id) DO UPDATE SET progress_json=excluded.progress_json,updated_at=CURRENT_TIMESTAMP`)
    .run(studentId, json);
  res.json({ ok: true });
});

app.get('/api/mentor/students/:studentId/pyq-tests', requireAuth, requireRole('mentor'), requireMentorStudentAccess, (req, res) => {
  const rows = db.prepare(`SELECT t.id, t.title, t.source_filename, t.created_at, t.questions_json,
      a.status, a.score, a.completed_at
    FROM mentor_pyq_tests t
    LEFT JOIN student_pyq_attempts a ON a.test_id=t.id AND a.student_id=t.student_id
    WHERE t.student_id=? AND t.mentor_id=?
    ORDER BY t.id DESC`).all(req.studentId, req.session.studentId);
  res.json({ tests: rows.map(row => ({
    id: row.id,
    title: row.title,
    sourceFilename: row.source_filename,
    questionCount: JSON.parse(row.questions_json).length,
    status: row.status || 'not_started',
    score: row.score,
    completedAt: row.completed_at,
    createdAt: row.created_at
  })) });
});

app.post('/api/mentor/students/:studentId/pyq-tests', requireAuth, requireRole('mentor'), requireMentorStudentAccess, uploadPdf, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a PDF file to upload.' });
  if (req.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return res.status(400).json({ error: 'The uploaded file is not a valid PDF.' });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!title || title.length > 120) return res.status(400).json({ error: 'Test title must be 1–120 characters.' });

  const parser = new PDFParse({ data: req.file.buffer });
  let extractedText = '';
  try {
    const info = await parser.getInfo();
    if (info.total > 150) return res.status(413).json({ error: 'PDFs must contain 150 pages or fewer.' });
    const extracted = await parser.getText({ pageJoiner: '\n' });
    extractedText = extracted.text;
  } catch (error) {
    console.error('Could not extract text from uploaded PYQ PDF:', error);
    return res.status(400).json({ error: 'Could not read this PDF. Check that it is not password-protected or damaged.' });
  } finally {
    await parser.destroy().catch(error => console.error('Could not release PDF parser resources:', error));
  }
  if (extractedText.length > 2000000) return res.status(413).json({ error: 'Extracted PDF text is too large to import.' });

  let questions;
  try {
    questions = parsePyqQuestions(extractedText);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  const sourceFilename = path.basename(req.file.originalname).slice(0, 200);
  const result = db.prepare(`INSERT INTO mentor_pyq_tests(student_id,mentor_id,title,source_filename,questions_json)
    VALUES(?,?,?,?,?)`)
    .run(req.studentId, req.session.studentId, title, sourceFilename, JSON.stringify(questions));
  res.status(201).json({
    id: Number(result.lastInsertRowid),
    title,
    sourceFilename,
    questionCount: questions.length
  });
});

app.get('/api/pyq-tests', requireAuth, requireRole('student'), (req, res) => {
  const rows = db.prepare(`SELECT t.id, t.title, t.source_filename, t.created_at, t.questions_json,
      u.username AS mentor, a.status, a.current_question, a.score, a.completed_at
    FROM mentor_pyq_tests t
    JOIN students u ON u.id=t.mentor_id
    LEFT JOIN student_pyq_attempts a ON a.test_id=t.id AND a.student_id=t.student_id
    WHERE t.student_id=?
    ORDER BY t.id DESC`).all(req.session.studentId);
  res.json({ tests: rows.map(row => ({
    id: row.id,
    title: row.title,
    sourceFilename: row.source_filename,
    mentor: row.mentor,
    questionCount: JSON.parse(row.questions_json).length,
    status: row.status || 'not_started',
    currentQuestion: row.current_question || 0,
    score: row.score,
    completedAt: row.completed_at,
    createdAt: row.created_at
  })) });
});

app.get('/api/pyq-tests/:id', requireAuth, requireRole('student'), (req, res) => {
  const testId = Number(req.params.id);
  if (!Number.isSafeInteger(testId) || testId < 1) return res.status(400).json({ error: 'Invalid test.' });
  const test = db.prepare('SELECT id, title, mentor_id, questions_json FROM mentor_pyq_tests WHERE id=? AND student_id=?')
    .get(testId, req.session.studentId);
  if (!test) return res.status(404).json({ error: 'PYQ test not found.' });

  db.prepare('INSERT INTO student_pyq_attempts(test_id,student_id) VALUES(?,?) ON CONFLICT(test_id,student_id) DO NOTHING')
    .run(testId, req.session.studentId);
  const attempt = db.prepare(`SELECT current_question, answers_json, score, status, completed_at
    FROM student_pyq_attempts WHERE test_id=? AND student_id=?`).get(testId, req.session.studentId);
  const questions = JSON.parse(test.questions_json);
  if (attempt.status === 'completed') {
    return res.json({
      id: test.id,
      title: test.title,
      mentorId: test.mentor_id,
      total: questions.length,
      completed: true,
      score: attempt.score,
      completedAt: attempt.completed_at,
      review: questionReview(questions, JSON.parse(attempt.answers_json))
    });
  }
  res.json({
    id: test.id,
    title: test.title,
    mentorId: test.mentor_id,
    total: questions.length,
    completed: false,
    currentQuestion: attempt.current_question,
    score: attempt.score,
    question: publicQuestion(questions[attempt.current_question])
  });
});

app.post('/api/pyq-tests/:id/answer', requireAuth, requireRole('student'), (req, res) => {
  const testId = Number(req.params.id);
  const questionIndex = req.body && req.body.questionIndex;
  const selectedIndex = req.body && req.body.selectedIndex;
  if (!Number.isSafeInteger(testId) || testId < 1 || !Number.isInteger(questionIndex) || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    return res.status(400).json({ error: 'Select one of the four options before submitting.' });
  }
  const test = db.prepare('SELECT questions_json FROM mentor_pyq_tests WHERE id=? AND student_id=?')
    .get(testId, req.session.studentId);
  if (!test) return res.status(404).json({ error: 'PYQ test not found.' });
  const attempt = db.prepare(`SELECT current_question, answers_json, score, status
    FROM student_pyq_attempts WHERE test_id=? AND student_id=?`).get(testId, req.session.studentId);
  if (!attempt) return res.status(409).json({ error: 'Open the test before submitting an answer.' });
  if (attempt.status !== 'in_progress') return res.status(409).json({ error: 'This test has already been completed.' });
  if (attempt.current_question !== questionIndex) return res.status(409).json({ error: 'This question was already submitted or is no longer current.' });

  const questions = JSON.parse(test.questions_json);
  const question = questions[attempt.current_question];
  if (!question) return res.status(409).json({ error: 'No unanswered question remains.' });
  const isCorrect = selectedIndex === question.correctIndex;
  const score = attempt.score + (isCorrect ? 4 : -1);
  const answers = JSON.parse(attempt.answers_json);
  answers.push({ selectedIndex, correct: isCorrect });
  const nextQuestion = attempt.current_question + 1;
  const completed = nextQuestion === questions.length;
  db.prepare(`UPDATE student_pyq_attempts
    SET current_question=?, answers_json=?, score=?, status=?, completed_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE NULL END
    WHERE test_id=? AND student_id=? AND status='in_progress'`)
    .run(nextQuestion, JSON.stringify(answers), score, completed ? 'completed' : 'in_progress', completed ? 1 : 0, testId, req.session.studentId);

  res.json({
    correct: isCorrect,
    correctIndex: question.correctIndex,
    questionNumber: question.number,
    total: questions.length,
    score,
    completed,
    nextQuestion: completed ? null : publicQuestion(questions[nextQuestion]),
    review: completed ? questionReview(questions, answers) : undefined
  });
});

app.get('/api/students/:studentId/lectures', requireAuth, getStudentIdForConversation, (req, res) => {
  const lectures = db.prepare(`SELECT l.id, l.mentor_id, l.title, l.url, l.created_at, u.username AS mentor
    FROM mentor_lectures l JOIN students u ON u.id=l.mentor_id
    WHERE l.student_id=? AND EXISTS (
      SELECT 1 FROM connections c WHERE c.status='accepted'
        AND ((c.requester_id=l.student_id AND c.recipient_id=l.mentor_id)
          OR (c.requester_id=l.mentor_id AND c.recipient_id=l.student_id))
    )
    ORDER BY l.id DESC`).all(req.studentId);
  res.json({ lectures: lectures.map(lecture => ({
    id: lecture.id,
    mentorId: lecture.mentor_id,
    mentor: lecture.mentor,
    title: lecture.title,
    url: lecture.url,
    createdAt: lecture.created_at
  })) });
});

app.post('/api/mentor/students/:studentId/lectures', requireAuth, requireRole('mentor'), (req, res) => {
  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId < 1 || !acceptedConnection(studentId, req.session.studentId)) {
    return res.status(403).json({ error: 'You do not have access to this student.' });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const rawUrl = typeof req.body.url === 'string' ? req.body.url.trim() : '';
  if (!title || title.length > 120) return res.status(400).json({ error: 'Lecture title must be 1–120 characters.' });
  let url;
  try { url = new URL(rawUrl); } catch { return res.status(400).json({ error: 'Enter a valid YouTube link.' }); }
  if (url.protocol !== 'https:' || !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(url.hostname.toLowerCase())) {
    return res.status(400).json({ error: 'Use an https YouTube or youtu.be link.' });
  }
  const result = db.prepare('INSERT INTO mentor_lectures(student_id,mentor_id,title,url) VALUES(?,?,?,?)')
    .run(studentId, req.session.studentId, title, url.toString());
  res.status(201).json({ id: Number(result.lastInsertRowid), title, url: url.toString() });
});

app.get('/api/students/:studentId/mentors/:mentorId/messages', requireAuth, requireConversationPair, (req, res) => {
  const rows = db.prepare(`SELECT id, sender_id, message, created_at FROM mentor_messages
    WHERE student_id=? AND mentor_id=? ORDER BY id DESC LIMIT 100`).all(req.studentId, req.mentorId);
  res.json({ messages: rows.reverse().map(row => ({
    id: row.id,
    senderId: row.sender_id,
    message: row.message,
    createdAt: row.created_at
  })) });
});

app.post('/api/students/:studentId/mentors/:mentorId/messages', requireAuth, requireConversationPair, (req, res) => {
  const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) return res.status(400).json({ error: 'Message must be 1–2000 characters.' });
  const result = db.prepare('INSERT INTO mentor_messages(student_id,mentor_id,sender_id,message) VALUES(?,?,?,?)')
    .run(req.studentId, req.mentorId, req.session.studentId, message);
  const row = db.prepare('SELECT created_at FROM mentor_messages WHERE id=?').get(result.lastInsertRowid);
  res.status(201).json({ id: Number(result.lastInsertRowid), senderId: req.session.studentId, message, createdAt: row.created_at });
});

app.get('/download.apk', (req, res, next) => {
  const apkPath = path.join(__dirname, 'NEET-Planner.apk');
  if (!fs.existsSync(apkPath)) return res.status(404).send('Android installer is not available.');
  res.download(apkPath, 'NEET-Planner.apk', error => {
    if (error && !res.headersSent) next(error);
  });
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`NEET Planner running at http://localhost:${PORT}`));
