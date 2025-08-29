// ----- Configuration -----
const MAX_CELLS = 10;
const EMPTY = null;
const SEARCH_DELAY = 380; // ms between window checks

// ----- State -----
let arr = new Array(MAX_CELLS).fill(EMPTY);
let currentLen = 0; // number of filled cells (prefix of arr)
let secret = [];
let level = 1;
let timeAttack = false;
let timerInterval = null;
let timeLeft = 60;
let reveal = false;

// ----- DOM -----
const strip = document.getElementById('arrayStrip');
const indexInput = document.getElementById('indexInput');
const valueInput = document.getElementById('valueInput');
const insertBtn = document.getElementById('insertBtn');
const deleteBtn = document.getElementById('deleteBtn');
const patternInput = document.getElementById('patternInput');
const searchBtn = document.getElementById('searchBtn');
const resetBtn = document.getElementById('resetBtn');
const timeMode = document.getElementById('timeMode');
const timerEl = document.getElementById('timer');
const msgBox = document.getElementById('messages');
const levelSelect = document.getElementById('levelSelect');
const levelBadge = document.getElementById('levelBadge');
const secretHint = document.getElementById('secretHint');
const revealBtn = document.getElementById('revealBtn');
const checkSecretBtn = document.getElementById('checkSecretBtn');

// ----- Audio (WebAudio simple sfx) -----
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function tone(freq=440, dur=0.12, type='sine', gain=.06) {
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type; o.frequency.value = freq; g.gain.value = gain;
  o.connect(g).connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + dur);
}
function beep() { tone(880, 0.09, 'square', .05); }
function buzz() { tone(120, 0.18, 'sawtooth', .07); tone(90, 0.18, 'sawtooth', .04); }
function fanfare() { [523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone(f,0.12,'triangle',.07), i*120)); }

// ----- Utils -----
function clamp(n, min, max){ return Math.max(min, Math.min(max, n)); }
function parsePattern(text){
  if (!text) return null;
  const parts = text.split(',').map(s=>s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const nums = parts.map(p => (p === '' || isNaN(+p) || +p < 0 || +p > 9) ? NaN : +p);
  if (nums.some(isNaN)) return null;
  return nums;
}
function randi(n){ return Math.floor(Math.random()*n); }

// ----- Rendering -----
function renderArray(highlightIdxs = new Set(), classesByIdx = {}){
  strip.innerHTML = '';
  for (let i=0; i<MAX_CELLS; i++){
    const cell = document.createElement('div');
    cell.className = 'cell index' + (arr[i]===EMPTY? ' empty':'');
    cell.dataset.idx = i;
    if (highlightIdxs.has(i)) cell.classList.add('checking');
    if (classesByIdx[i]) cell.classList.add(...classesByIdx[i]);
    cell.textContent = arr[i]===EMPTY? '': arr[i];
    strip.appendChild(cell);
  }
}

function message(text, kind='info'){
  msgBox.innerHTML = `<div class="msg ${kind}">${text}</div>`;
}

function updateHints(){
  levelBadge.textContent = `Level ${level}`;
  const len = level===1? 2: 3; // Level 1 => 2 digits, Level 2/3 => 3 digits
  secretHint.textContent = reveal ? `Secret: [${secret.join(', ')}]${level===3 ? ' (reverse required)' : ''}` : `Secret pattern length: ${len}${level===3 ? ' (reverse required)' : ''}`;
}

// ----- Game Logic -----
function resetArray(){
  arr = new Array(MAX_CELLS).fill(EMPTY);
  currentLen = 0;
  renderArray();
  message('Array reset.', 'info');
}

function generateSecret(){
  const len = level===1? 2 : 3;
  secret = Array.from({length: len}, ()=> randi(10));
  updateHints();
}

function startTimer(){
  timeLeft = 60; timerEl.textContent = timeLeft + 's';
  clearInterval(timerInterval);
  timerInterval = setInterval(()=>{
    timeLeft--; timerEl.textContent = timeLeft + 's';
    if (timeLeft <= 0){
      clearInterval(timerInterval);
      message('⏳ Time up! Try again or toggle Time Attack off.', 'warn');
      buzz();
    }
  }, 1000);
}

function stopTimer(success=false){
  if (timerInterval) clearInterval(timerInterval);
  if (success){ timerEl.textContent = (60 - timeLeft) + 's'; }
}

// Insert operation
async function insertAt(index, value){
  if (Number.isNaN(index) || Number.isNaN(value)) { message('Enter valid index and value (0–9).', 'warn'); buzz(); return; }
  if (index < 0 || index > currentLen || index >= MAX_CELLS) { message('Index out of bounds!', 'warn'); buzz(); return; }
  if (currentLen >= MAX_CELLS) { message('Array is full! Cannot insert.', 'warn'); buzz(); return; }

  const classes = {};
  for (let i=index; i<currentLen; i++) classes[i] = ['shift-right'];
  renderArray(new Set(), classes);
  await new Promise(r=>setTimeout(r, 260));

  for (let i=currentLen; i>index; i--) arr[i] = arr[i-1];
  arr[index] = value;
  currentLen++;

  renderArray();
  strip.children[index].classList.add('fade-in');

  message(`Inserted ${value} at index ${index}!`, 'ok');
  beep();
  checkWinAuto();
}

// Delete operation
async function deleteAt(index){
  if (Number.isNaN(index)) { message('Enter a valid index (0–9).', 'warn'); buzz(); return; }
  if (index < 0 || index >= currentLen) { message('Index out of bounds!', 'warn'); buzz(); return; }

  const classes = { [index]: ['shrink-out'] };
  for (let i=index+1; i<currentLen; i++) classes[i] = ['shift-left'];
  renderArray(new Set(), classes);
  await new Promise(r=>setTimeout(r, 260));

  for (let i=index; i<currentLen-1; i++) arr[i] = arr[i+1];
  arr[currentLen-1] = EMPTY;
  currentLen--;

  renderArray();
  message(`Deleted element at index ${index}.`, 'ok');
  beep();
}

// Linear search
async function searchPattern(pattern){
  if (!Array.isArray(pattern) || !pattern.length || pattern.some(n=>Number.isNaN(n))){
    message('Enter a valid pattern (e.g., 1,2,3).', 'warn'); buzz(); return {found:false, index:-1};
  }
  if (pattern.length > currentLen){ message('Pattern longer than current array!', 'warn'); buzz(); return {found:false, index:-1}; }

  const lastStart = currentLen - pattern.length;
  for (let start=0; start<=lastStart; start++){
    const windowIdxs = new Set(Array.from({length: pattern.length}, (_,k)=> start+k));
    renderArray(windowIdxs);
    await new Promise(r=>setTimeout(r, SEARCH_DELAY));

    let allMatch = true;
    for (let k=0; k<pattern.length; k++){
      if (arr[start+k] !== pattern[k]) { allMatch = false; break; }
    }

    const classes = {};
    windowIdxs.forEach(i=> classes[i] = [allMatch? 'match' : 'no-match']);
    renderArray(windowIdxs, classes);
    await new Promise(r=>setTimeout(r, 260));

    if (allMatch){
      message(`Pattern [${pattern.join(', ')}] found at index ${start}!`, 'ok');
      beep();
      return {found:true, index:start};
    }
  }

  message(`Pattern [${pattern.join(', ')}] not found.`, 'info');
  return {found:false, index:-1};
}

function reversed(arr){ return [...arr].reverse(); }

async function checkWinAuto(){
  const target = (level===3) ? reversed(secret) : secret;
  const {found} = await searchPattern(target);
  if (found){
    stopTimer(true);
    message(`🎉 Level Complete! Secret ${level===3?'(reverse) ':''}pattern [${secret.join(', ')}] unlocked${timeAttack?` in ${60-timeLeft} seconds`:''}!`, 'ok');
    fanfare();
  }
}

// ----- Event handlers -----
insertBtn.addEventListener('click', ()=>{
  const idx = clamp(parseInt(indexInput.value,10), -999, 999);
  const val = clamp(parseInt(valueInput.value,10), 0, 9);
  insertAt(idx, val);
});

deleteBtn.addEventListener('click', ()=>{
  const idx = clamp(parseInt(indexInput.value,10), -999, 999);
  deleteAt(idx);
});

searchBtn.addEventListener('click', async ()=>{
  const p = parsePattern(patternInput.value);
  const res = await searchPattern(p);
  if (res.found) beep(); else buzz();
});

resetBtn.addEventListener('click', ()=>{
  resetArray();
  if (timeAttack) { startTimer(); }
});

timeMode.addEventListener('change', (e)=>{
  timeAttack = e.target.checked;
  if (timeAttack) startTimer(); else { stopTimer(); timerEl.textContent = '60s'; }
});

levelSelect.addEventListener('change', (e)=>{
  level = parseInt(e.target.value,10);
  document.body.style.setProperty('--accent', level===1? '#8b5cf6' : level===2? '#22d3ee' : '#f43f5e');
  levelBadge.textContent = `Level ${level}`;
  generateSecret();
  resetArray();
  message(`Level set to ${level}. New secret generated.`, 'info');
});

revealBtn.addEventListener('click', ()=>{ reveal = !reveal; updateHints(); });

checkSecretBtn.addEventListener('click', async ()=>{ await checkWinAuto(); });

// Keyboard helpers
valueInput.addEventListener('keydown', (e)=>{ if (e.key==='Enter') insertBtn.click(); });
indexInput.addEventListener('keydown', (e)=>{ if (e.key==='Enter') deleteBtn.click(); });
patternInput.addEventListener('keydown', (e)=>{ if (e.key==='Enter') searchBtn.click(); });

// ----- Init -----
function init(){
  generateSecret();
  updateHints();
  renderArray();
  message('Welcome! Insert, delete, and search to crack the code. The secret pattern is generated based on the selected level.', 'info');
}
init();
