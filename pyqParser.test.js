const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePyqQuestions } = require('./pyqParser');

test('parses numbered four-option questions and a same-file answer key', () => {
  const questions = parsePyqQuestions(`Question 1. Which number is even?
2 is the only even prime.
A. 1
B. 2
C. 3
D. 5
Q2. Choose the correct element.
A) Helium
B) Neon
C) Argon
D) All of these
Answer Key: 1-B, 2-(D)
Solutions
1. The explanation mentions the answer again.`);

  assert.equal(questions.length, 2);
  assert.equal(questions[0].question, 'Which number is even? 2 is the only even prime.');
  assert.deepEqual(questions[0].options, ['1', '2', '3', '5']);
  assert.equal(questions[0].correctIndex, 1);
  assert.equal(questions[1].correctIndex, 3);
});

test('ignores PDF cover text and instructions before the first numbered question', () => {
  const questions = parsePyqQuestions(`NEET (UG) Previous Year Questions
Instructions: Select one correct answer.

1. Which number is even?
A. 1
B. 2
C. 3
D. 5
Answer Key
1. B`);

  assert.equal(questions.length, 1);
  assert.equal(questions[0].question, 'Which number is even?');
  assert.equal(questions[0].correctIndex, 1);
});

test('rejects PDFs without extractable selectable text', () => {
  assert.throws(() => parsePyqQuestions(''), /selectable text/);
});

test('rejects missing choices or incomplete answer keys rather than guessing', () => {
  const missingOption = `1. Pick one.
A. First
B. Second
C. Third
Answer Key
1. A`;
  const missingAnswer = `1. Pick one.
A. First
B. Second
C. Third
D. Fourth
Answer Key
1. A
2. B`;

  assert.throws(() => parsePyqQuestions(missingOption), /four non-empty options/);
  assert.throws(() => parsePyqQuestions(missingAnswer), /exactly one answer/);
});
