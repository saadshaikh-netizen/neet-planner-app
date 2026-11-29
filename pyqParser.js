const OPTION_LABELS = ['A', 'B', 'C', 'D'];

function parseAnswerKey(text) {
  const answers = new Map();
  const entryPattern = /(?:^|[\s,;|])(?:Q(?:uestion)?\s*)?(\d{1,3})\s*[.)\-:]?\s*(?:\(([A-D])\)|([A-D]))(?=$|[\s,;|])/gi;

  for (const line of text.split('\n')) {
    let match;
    while ((match = entryPattern.exec(line)) !== null) {
      const number = Number(match[1]);
      const answer = (match[2] || match[3]).toUpperCase();
      if (answers.has(number)) throw new Error(`Answer key has more than one answer for question ${number}.`);
      answers.set(number, answer);
    }
    entryPattern.lastIndex = 0;
  }
  return answers;
}

function parseQuestionBlock(block) {
  const prompt = [];
  const optionParts = new Map();
  let activeOption = null;
  const optionPattern = /^\s*(?:\(([A-D])\)|([A-D])[.)])\s*(.*)$/i;

  for (const line of block.lines) {
    const optionMatch = line.match(optionPattern);
    if (optionMatch) {
      activeOption = (optionMatch[1] || optionMatch[2]).toUpperCase();
      if (optionParts.has(activeOption)) throw new Error(`Question ${block.number} repeats option ${activeOption}.`);
      optionParts.set(activeOption, [optionMatch[3]]);
    } else if (activeOption) {
      optionParts.get(activeOption).push(line);
    } else {
      prompt.push(line);
    }
  }

  const question = prompt.join(' ').replace(/\s+/g, ' ').trim();
  if (!question) throw new Error(`Question ${block.number} has no question text.`);
  if (question.length > 3000) throw new Error(`Question ${block.number} is too long to import.`);

  const options = OPTION_LABELS.map(label => {
    const parts = optionParts.get(label);
    return parts ? parts.join(' ').replace(/\s+/g, ' ').trim() : '';
  });
  if (options.some(option => !option)) {
    throw new Error(`Question ${block.number} must have four non-empty options labelled A, B, C and D.`);
  }
  if (options.some(option => option.length > 1000)) {
    throw new Error(`An option in question ${block.number} is too long to import.`);
  }
  return { number: block.number, question, options };
}

function parsePyqQuestions(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('No selectable text was found. Scanned/image-only PDFs are not supported.');
  }

  const normalized = text
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .filter(line => line && !/^(?:page\s*)?\d+\s*(?:of\s*\d+)?$/i.test(line))
    .join('\n');

  const answerKeyHeading = /^\s*(?:answer\s*key|answer\s*keys|correct\s*answers?|answers)\s*:?\s*/im;
  const answerKeyMatch = answerKeyHeading.exec(normalized);
  if (!answerKeyMatch) throw new Error('Could not find an "Answer Key" section in the PDF.');

  const questionText = normalized.slice(0, answerKeyMatch.index);
  let answerText = normalized.slice(answerKeyMatch.index + answerKeyMatch[0].length);
  const solutionHeading = /^\s*(?:detailed\s*)?(?:solutions?|explanations?)\s*:?\s*$/im;
  const solutionMatch = solutionHeading.exec(answerText);
  if (solutionMatch) answerText = answerText.slice(0, solutionMatch.index);
  const questionHeader = /^\s*(?:Q(?:uestion)?\s*)?(\d{1,3})\s*[.):]\s*(.*)$/i;
  const blocks = [];
  let current = null;

  for (const line of questionText.split('\n')) {
    const header = line.match(questionHeader);
    if (header) {
      if (current) blocks.push(current);
      current = { number: Number(header[1]), lines: [header[2]].filter(Boolean) };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  if (!blocks.length) {
    throw new Error('Could not identify numbered questions before the answer key. Start each question on a new line with a number, such as "1." or "Q1.".');
  }
  if (blocks.length > 200) throw new Error('A single PYQ test can contain at most 200 questions.');
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].number !== i + 1) {
      throw new Error('Questions must be numbered consecutively starting at 1.');
    }
  }

  const answers = parseAnswerKey(answerText);
  if (answers.size !== blocks.length || blocks.some(block => !answers.has(block.number))) {
    throw new Error('The answer key must contain exactly one answer (A–D) for every question.');
  }

  return blocks.map(block => {
    const question = parseQuestionBlock(block);
    question.correctIndex = OPTION_LABELS.indexOf(answers.get(block.number));
    return question;
  });
}

module.exports = { parsePyqQuestions };
