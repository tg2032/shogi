// UI tests for shogi.html using jsdom. Run: npm i --no-save jsdom && node test/ui.test.js
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'shogi.html'), 'utf8');
let failed = 0;
const results = [];

function load() {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/shogi.html' });
  const w = dom.window;
  const $ = (id) => w.document.getElementById(id);
  const ev = (code) => w.eval(code);
  // Start every scenario from an empty custom position (no AI scheduled).
  const setup = (side) => {
    w.localStorage.clear();
    $('side').value = String(side);
    ev('resetGame(true);board.fill(null);hands=emptyHands();');
  };
  const fin = () => ev('legalC=null;zCompute();render();');
  const over = () => [$('overTitle').textContent, $('overSub').textContent];
  return { dom, w, $, ev, setup, fin, over };
}

async function test(name, fn) {
  const t = load();
  try {
    await fn(t);
    results.push('ok   ' + name);
  } catch (e) {
    failed++;
    results.push('FAIL ' + name + '\n     ' + (e && e.message || e));
  } finally {
    t.dom.window.close();
  }
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (cond, ms = 10000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (cond()) return true; await wait(50); }
  return false;
};

(async () => {
  await test('page loads in sente mode with the status and no error bar', async ({ $, ev }) => {
    eq($('status').textContent, 'あなたの番（先手）');
    eq(ev('[me,ai,turn]'), [0, 1, 0]);
    eq($('errbar').classList.contains('on'), false);
  });

  await test('level selector offers every engine level, easiest first', async ({ $, ev }) => {
    eq([...$('level').options].map((o) => o.value), ev('LEVELS'));
    eq($('level').options[0].textContent, 'はじめの一歩');
  });

  await test('gote: board is rotated (coordinates and king position)', async ({ $, ev, w, setup }) => {
    setup(1);
    ev('initState();me=1;ai=0;render();');
    eq(w.document.querySelector('.coord.f').textContent, '1');
    eq(w.document.querySelector('.coord.r').textContent, '九');
    // own king (gote, board index 4) is shown on the bottom row (DOM index 76)
    const k = [...w.document.querySelectorAll('.sq')].findIndex((e) => e.getAttribute('aria-label').endsWith('玉') && !e.getAttribute('aria-label').includes('相手'));
    eq(k, 76);
  });

  await test('sente: you checkmate with a gold drop even on move 256 (mate beats the move cap)', async ({ $, ev, setup, fin, over }) => {
    setup(0);
    ev(`board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};
        board[1*9+5]={t:'R',o:0,pr:false};board[3*9+1]={t:'R',o:0,pr:false};hands[0].G=1;
        turn=0;moveLog=new Array(255).fill('x');kifLog=new Array(255).fill('');`);
    fin();
    ev(`doPlayerMove(legalMoves().find(m=>m.d==='G'&&m.t===1));`);
    await wait(50);
    eq(over(), ['チェックメイト', 'あなたの勝ちです！']);
  });

  await test('gote: you checkmate (mirrored position)', async ({ ev, setup, fin, over }) => {
    setup(1);
    ev(`board[80]={t:'K',o:0,pr:false};board[0]={t:'K',o:1,pr:false};
        board[66]={t:'R',o:1,pr:false};board[52]={t:'R',o:1,pr:false};hands[1].G=1;turn=1;`);
    fin();
    ev(`doPlayerMove(legalMoves().find(m=>m.d==='G'&&m.t===79));`);
    await wait(50);
    eq(over(), ['チェックメイト', 'あなたの勝ちです！']);
  });

  await test('gote: you are checkmated', async ({ ev, setup, fin, over }) => {
    setup(1);
    ev(`board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};
        board[1]={t:'G',o:0,pr:false};board[1*9+5]={t:'R',o:0,pr:false};board[3*9+1]={t:'R',o:0,pr:false};
        turn=1;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev('afterMove()');
    await wait(50);
    eq(over(), ['チェックメイト', 'あなたの負けです。']);
  });

  await test('declaration button: disabled at 25 points, enabled at 30, wins (sente)', async ({ $, ev, setup, fin, over }) => {
    setup(0);
    ev(`board[1]={t:'K',o:0,pr:false};board[80]={t:'K',o:1,pr:false};
        for(let c=0;c<9;c++)board[2*9+c]={t:'G',o:0,pr:false};
        board[13]={t:'S',o:0,pr:false};hands[0].R=3;turn=0;`);
    fin();
    eq($('btnDeclare').disabled, true);
    ev('hands[0].R=4;');
    fin();
    eq($('btnDeclare').disabled, false);
    $('btnDeclare').click();
    await wait(50);
    eq(over()[0], '入玉宣言');
    eq($('record').textContent, '1勝 0敗 0引分');
  });

  await test('declaration works for gote too (mirrored)', async ({ $, ev, setup, fin, over }) => {
    setup(1);
    ev(`board[0]={t:'K',o:0,pr:false};board[79]={t:'K',o:1,pr:false};
        for(let c=0;c<9;c++)board[80-(2*9+c)]={t:'G',o:1,pr:false};
        board[67]={t:'S',o:1,pr:false};hands[1].R=4;turn=1;`);
    fin();
    eq($('btnDeclare').disabled, false);
    $('btnDeclare').click();
    await wait(50);
    eq(over()[0], '入玉宣言');
  });

  await test('the AI declares when it can (you lose)', async ({ $, ev, setup, fin, over }) => {
    setup(1);
    ev(`board[80]={t:'K',o:1,pr:false};board[1]={t:'K',o:0,pr:false};
        for(let c=0;c<9;c++)board[2*9+c]={t:'G',o:0,pr:false};
        board[13]={t:'S',o:0,pr:false};hands[0].R=4;turn=0;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev('startIfAI()');
    await wait(400);
    eq(over(), ['入玉宣言', '相手が入玉宣言しました。あなたの負けです。']);
    eq($('record').textContent, '0勝 1敗 0引分');
  });

  // Synthetic repetition: position key K occurs 4 times; `checker` gave check on every move in the last cycle.
  const repScenario = (side, checker) => `(function(){
    const k=posKey();
    repList=[k,'x',k,'x',k,'x',k];
    repMovers=[-1,${checker},${checker ^ 1},${checker},${checker ^ 1},${checker},${checker ^ 1}];
    repChecks=[false,true,false,true,false,true,false];
    repCount={};repCount[k]=4;
    afterMove();})()`;

  await test('perpetual check loses: sente player is the checker (loss), gote AI is the checker (win)', async ({ ev, setup, fin, over }) => {
    setup(0);
    ev(`board[4]={t:'K',o:1,pr:false};board[76]={t:'K',o:0,pr:false};turn=0;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev(repScenario(0, 0));
    eq(over()[0], '連続王手の千日手');
    eq(over()[1], 'あなたの連続王手による反則負けです。');
    setup(0);
    ev(`board[4]={t:'K',o:1,pr:false};board[76]={t:'K',o:0,pr:false};turn=0;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev(repScenario(0, 1));
    eq(over()[1], '相手の連続王手によるあなたの勝ちです！');
  });

  await test('perpetual check with the player as gote is judged for the right side', async ({ ev, setup, fin, over }) => {
    setup(1);
    ev(`board[4]={t:'K',o:1,pr:false};board[76]={t:'K',o:0,pr:false};turn=1;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev(repScenario(1, 1));
    eq(over()[1], 'あなたの連続王手による反則負けです。');
    setup(1);
    ev(`board[4]={t:'K',o:1,pr:false};board[76]={t:'K',o:0,pr:false};turn=1;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev(repScenario(1, 0));
    eq(over()[1], '相手の連続王手によるあなたの勝ちです！');
  });

  await test('plain fourfold repetition without perpetual check is a draw', async ({ ev, setup, fin, over }) => {
    setup(0);
    ev(`board[4]={t:'K',o:1,pr:false};board[76]={t:'K',o:0,pr:false};turn=0;moveLog=['a','b'];kifLog=['',''];`);
    fin();
    ev(`(function(){const k=posKey();repList=[k,'x',k,'x',k,'x',k];repMovers=[-1,0,1,0,1,0,1];
      repChecks=[false,false,false,false,false,false,false];repCount={};repCount[k]=4;afterMove();})()`);
    eq(over(), ['千日手', '同じ局面が4回現れました。引き分けです。']);
  });

  await test('jishogi: draw at 256 moves; resign loses', async ({ $, ev, setup, fin, over }) => {
    setup(1);
    ev(`board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};board[40]={t:'G',o:0,pr:false};
        turn=1;moveLog=new Array(256).fill('x');kifLog=new Array(256).fill('');`);
    fin();
    ev('afterMove()');
    await wait(50);
    eq(over(), ['持将棋', '256手に達したため、引き分けです。']);
    ev(`resetGame(true);board.fill(null);hands=emptyHands();board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};turn=1;`);
    fin();
    $('btnResign').click();
    await wait(50);
    eq(over(), ['投了', 'あなたの負けです。']);
    eq($('record').textContent, '0勝 1敗 1引分');
  });

  await test('gote: AI moves first, then autosave resumes as gote with the board rotated', async ({ $, ev, w }) => {
    w.localStorage.clear();
    $('level').value = 'beginner';
    $('side').value = '1';
    $('btnNew').click();
    for (let i = 0; i < 60 && ev('moveLog.length') < 1; i++) await wait(100);
    eq(ev('[me,ai,turn,moveLog.length]'), [1, 0, 1, 1]);
    eq($('status').textContent, 'あなたの番（後手）');
    const saved = w.localStorage.getItem('shogi_autosave');
    if (!saved) throw new Error('no autosave');
    eq(JSON.parse(saved).me, 1);
    eq($('btnUndo').disabled, true, 'undo must be disabled right after the AI first move');
  });

  await test('kifu entries are rendered as text, never as HTML', async ({ ev, w }) => {
    ev(`moveLog=['<img src=x onerror=window.__pwned=1>'];kifLog=[''];kifuRendered=0;document.getElementById('kifu').innerHTML='';renderKifu();`);
    eq(w.document.querySelectorAll('#kifu img').length, 0);
    eq(w.document.querySelector('#kifu .mv').textContent, '▲<img src=x onerror=window.__pwned=1>');
  });

  await test('saved games with a non-string or mismatched record are rejected', async ({ ev }) => {
    eq(ev(`(function(){const s=JSON.parse(JSON.stringify(snapshot()));s.moveLog=['x'];s.kifLog=['y'];
      const ok=validSnap(s);s.moveLog=[5];const bad1=validSnap(s);s.moveLog=['x'];s.kifLog=['y','z'];const bad2=validSnap(s);
      return [ok,bad1,bad2];})()`), [true, false, false]);
  });

  await test('KIF export: header and origin square of the first move', async ({ ev }) => {
    ev('resetGame(true);');
    ev(`doPlayerMove(legalMoves().find(x=>x.f===6*9+2&&x.t===5*9+2));`);
    await wait(50);
    const kif = ev('kifText()');
    const lines = kif.split('\n');
    eq(lines.slice(0, 3), ['手合割：平手', '先手：あなた', lines[2]], kif);
    eq(lines[2].startsWith('後手：AI'), true, kif);
    eq(lines[4], '   1 ７六歩(77)', kif);
  });

  await test('coach mode off: no automatic recommendation and no evaluation text', async ({ $, ev }) => {
    ev('resetGame(true);');
    ev('coachKick();');
    await wait(300);
    eq($('hintOut').textContent, '');
    eq($('coachOut').textContent, '');
    eq(ev('hintBusy'), false);
  });

  await test('coach mode: recommends a move on your turn and praises playing it', async ({ $, ev }) => {
    $('coach').checked = true;
    ev('resetGame(true);coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    eq($('hintOut').textContent.startsWith('指南: おすすめは '), true, $('hintOut').textContent);
    ev(`(function(){const h=hintMove;doPlayerMove(legalMoves().find(x=>x.f===h.f&&x.t===h.t&&!!x.pr===!!h.pr&&(x.d||null)===(h.d||null)));})()`);
    await waitFor(() => $('coachOut').textContent !== '');
    eq($('coachOut').textContent.startsWith('✓ おすすめどおりです'), true, $('coachOut').textContent);
  });

  await test('coach mode: a move that hangs the rook is flagged as a mistake', async ({ $, ev, setup, fin }) => {
    setup(0);
    $('coach').checked = true;
    ev(`board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};
        board[39]={t:'R',o:0,pr:false};board[20]={t:'G',o:1,pr:false};turn=0;`);
    fin();
    ev('coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    eq($('hintOut').textContent.startsWith('指南: おすすめは '), true, $('hintOut').textContent);
    ev(`doPlayerMove(legalMoves().find(x=>x.f===39&&x.t===21));`);
    await waitFor(() => $('coachOut').textContent !== '');
    const t = $('coachOut').textContent;
    eq(/疑問手|悪手/.test(t), true, t);
    eq(/相手の有力な応手: △.+を取る/.test(t), true, t);
    eq(ev('coachSummary()').startsWith('指南の評価（1手）'), true, ev('coachSummary()'));
  });

  {
    // startup path: coach setting persisted, no autosave -> recommendation appears without any click
    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/shogi.html',
      beforeParse(w) { w.localStorage.setItem('shogi_coach', '1'); } });
    try {
      const w = dom.window;
      const ok = await waitFor(() => w.document.getElementById('hintOut').textContent.startsWith('指南'));
      eq(ok, true, 'hintOut=' + w.document.getElementById('hintOut').textContent);
      eq(w.document.getElementById('coach').checked, true);
      results.push('ok   coach mode: persisted setting gives a recommendation right after page load');
    } catch (e) {
      failed++;
      results.push('FAIL coach mode: persisted setting gives a recommendation right after page load\n     ' + (e && e.message || e));
    } finally { dom.window.close(); }
  }

  await test('coach mode: a hint requested with coach off is not used as the evaluation baseline', async ({ $, ev }) => {
    ev('resetGame(true);requestHint();');
    await waitFor(() => $('hintOut').textContent.startsWith('ヒント'));
    $('coach').checked = true;
    // the coach analyses the position afresh instead of trusting the plain hint
    ev(`window.__fresh=0;const o=coachSearch;coachSearch=function(snap){if(snap)window.__fresh++;return o.apply(this,arguments);};`);
    ev(`doPlayerMove(legalMoves().find(x=>x.f===6*9+2&&x.t===5*9+2));`);
    eq(await waitFor(() => ev('moveLog.length===2&&!thinking')), true);
    eq(ev('window.__fresh'), 1);
    eq(/^[✓◎○△✕]/.test($('coachOut').textContent), true, $('coachOut').textContent);
  });

  await test('coach mode: undo right after a coached move does not leave the board locked', async ({ $, ev }) => {
    $('coach').checked = true;
    ev('resetGame(true);coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    ev(`(function(){const h=hintMove;const m=legalMoves().find(x=>!(x.f===h.f&&x.t===h.t));doPlayerMove(m);})()`);
    await wait(100);
    $('btnUndo').click();
    await wait(300);
    eq(ev('[thinking,turn,me,moveLog.length]'), [false, 0, 0, 0]);
  });

  await test('coach mode: the game-over dialog summarises the rated moves, ignoring taken-back plies', async ({ $, ev }) => {
    ev('resetGame(true);');
    ev(`moveLog=['a','b','c'];coachMarks=['good',undefined,'bad','warn'];`);
    ev(`endGame('lose','投了','あなたの負けです。');`);
    eq($('overSub').textContent, 'あなたの負けです。\n指南の評価（2手）: 好手以上 1・疑問手 0・悪手 1');
    ev('resetGame(true);');
    ev(`endGame('lose','投了','あなたの負けです。');`);
    eq($('overSub').textContent, 'あなたの負けです。');
  });

  await test('coach mode: a mating move counts as a good move in the summary', async ({ $, ev, setup, fin }) => {
    setup(0);
    $('coach').checked = true;
    ev(`board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};
        board[1*9+5]={t:'R',o:0,pr:false};board[3*9+1]={t:'R',o:0,pr:false};hands[0].G=1;turn=0;`);
    fin();
    ev(`doPlayerMove(legalMoves().find(m=>m.d==='G'&&m.t===1));`);
    await wait(50);
    eq($('overSub').textContent, 'あなたの勝ちです！\n指南の評価（1手）: 好手以上 1・疑問手 0・悪手 0');
  });

  await test('coach mode: move ratings survive an autosave reload, and invalid values are dropped', async ({ ev, w }) => {
    ev('resetGame(true);');
    ev(`doPlayerMove(legalMoves().find(x=>x.f===6*9+2&&x.t===5*9+2));`);
    ev(`coachMark('warn');`);
    ev('coachMarks=[];loadAutosave();');
    eq(ev('coachSummary()'), '指南の評価（1手）: 好手以上 0・疑問手 1・悪手 0');
    const key = ev('SAVE_KEY');
    const saved = JSON.parse(w.localStorage.getItem(key));
    saved.cm = ['toString', 'bad', 'bad'];
    w.localStorage.setItem(key, JSON.stringify(saved));
    ev('loadAutosave();');
    eq(ev('coachSummary()'), '');
  });

  await test('coach mode: the hint region stops announcing while the coach region announces', async ({ $, w }) => {
    eq($('hintOut').getAttribute('aria-live'), 'polite');
    $('coach').checked = true;
    $('coach').dispatchEvent(new w.Event('change'));
    eq($('hintOut').getAttribute('aria-live'), 'off');
    eq($('coachOut').getAttribute('aria-live'), 'polite');
    $('coach').checked = false;
    $('coach').dispatchEvent(new w.Event('change'));
    eq($('hintOut').getAttribute('aria-live'), 'polite');
  });

  await test('coach mode: first moves follow the standard opening (sente 7g-7f, gote 3c-3d)', async ({ $, ev }) => {
    $('coach').checked = true;
    ev('resetGame(true);coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    eq($('hintOut').textContent.startsWith('指南: おすすめは ７六歩 ─ 角の通り道を開けます'), true, $('hintOut').textContent);
    $('side').value = '1';
    ev('resetGame(true);');
    ev(`(function(){const m=legalMoves().find(x=>x.f===6*9+2&&x.t===5*9+2);moveLog.push(kifuOf(m));kifLog.push(kifLineOf(m));undoStack.push(snapshot());applyMove(m);lastMove={f:m.f,t:m.t};pushRep(0,false);legalC=null;render();})()`);
    eq(ev('[me,turn,moveLog.length]'), [1, 1, 1]);
    ev('coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    eq($('hintOut').textContent.startsWith('指南: おすすめは ３四歩'), true, $('hintOut').textContent);
  });

  await test('coach mode: the opening guide leads both sides through the castle, with a reason', async ({ ev }) => {
    // this test is about the order of the guide; the search-based veto is covered by the next test
    ev('moveValue=function(){return 0;};');
    const line = (side) => ev(`(function(){
      resetGame(true);me=${side};ai=${side ^ 1};
      const out=[];
      const play=m=>{const mover=turn;applyMove(m);moveLog.push('x');kifLog.push('');pushRep(mover,false);legalC=null;};
      // the opponent only shuffles a gold back and forth, so nothing ever needs an answer
      const shuffle=()=>{const f=${side}===0?3:77,g=${side}===0?12:68;const a=board[f]?f:g,b=a===f?g:f;
        play(legalMoves().find(x=>x.f===a&&x.t===b));};
      if(${side}===1)shuffle();
      for(let n=0;n<8;n++){
        const r=bookMove(legalMoves()[0],moveLog.length,60000);
        if(!r)break;
        out.push(kifuOf(r.m)+(r.why?'':'?'));
        play(r.m);shuffle();
      }
      return out;})()`);
    eq(line(0), ['７六歩', '２六歩', '２五歩', '４八銀', '６八王', '７八王', '５八金右', '９六歩']);
    eq(line(1), ['３四歩', '８四歩', '８五歩', '６二銀', '４二玉', '３二玉', '５二金右', '１四歩']);
  });

  await test('coach mode: the guide defends the bishop side when the pawn arrives, and yields to urgent moves', async ({ ev, setup, fin }) => {
    ev(`resetGame(true);board[56]=null;board[47]={t:'P',o:0,pr:false};board[2*9+1]=null;board[37]={t:'P',o:1,pr:false};moveLog=new Array(6).fill('x');`);
    fin();
    eq(ev(`(function(){const r=bookMove(legalMoves()[0],moveLog.length,60000);return r&&kifuOf(r.m);})()`), '７七角');
    // an enemy rook can simply be taken: no guide move may replace the capture
    ev(`resetGame(true);board[49]={t:'R',o:1,pr:false};moveLog=new Array(6).fill('x');`);
    fin();
    eq(ev(`(function(){return bookMove(legalMoves().find(x=>x.f===58&&x.t===49),moveLog.length,60000);})()`), null);
    ev(`resetGame(true);moveLog=new Array(24).fill('x');`);
    fin();
    eq(ev('bookMove(legalMoves()[0],moveLog.length,3000)'), null);
    // with no time left the guide gives up instead of overrunning
    ev('resetGame(true);');
    eq(ev('bookMove(legalMoves()[0],0,0)'), null);
  });

  await test('coach mode: a guide entry applies only to the piece it describes', async ({ ev, fin }) => {
    ev(`resetGame(true);moveValue=function(){return 0;};
        board.fill(null);hands=emptyHands();board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};
        board[61]={t:'R',o:0,pr:false};turn=0;`);
    fin();
    eq(ev('bookMove(legalMoves()[0],0,60000)'), null);
    ev(`board[61]={t:'P',o:0,pr:false};`);
    fin();
    eq(ev(`kifuOf(bookMove(legalMoves()[0],0,60000).m)`), '２六歩');
  });

  await test('coach mode: mate is described in words, and a missed or allowed mate is rated', async ({ $, ev, setup, fin }) => {
    setup(0);
    $('coach').checked = true;
    ev(`board[0]={t:'K',o:1,pr:false};board[80]={t:'K',o:0,pr:false};
        board[1*9+5]={t:'R',o:0,pr:false};board[3*9+1]={t:'R',o:0,pr:false};hands[0].G=1;turn=0;`);
    fin();
    ev('coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    const h = $('hintOut').textContent;
    eq(h.endsWith('（詰みの順があります）'), true, h);
    eq(ev(`coachJudge({bs:MATE-1,txt:'x'},4000).c`), 'warn');
    eq(ev(`coachJudge({bs:MATE-1,txt:'x'},4000).t.startsWith('△ 詰みの順がありました')`), true);
    eq(ev(`coachJudge({bs:MATE-1,txt:'x'},MATE-5).c`), 'good');
    eq(ev(`coachJudge({bs:0,txt:'x'},-MATE+2).t.includes('詰まされる形')`), true);
  });

  await test('coach mode: each reason states a fact about the recommended move', async ({ ev, setup, fin }) => {
    // [pieces as "row,col,type,owner", sente hand, move as [from,to,drop,promote], expected sentence]
    const reason = (pieces, hand, mv) => {
      setup(0);
      for (const [r, c, t, o] of pieces) ev(`board[${r * 9 + c}]={t:'${t}',o:${o},pr:false};`);
      for (const t of hand) ev(`hands[0].${t}++;`);
      ev('turn=0;');
      fin();
      const [f, t, d, pr] = mv;
      return ev(`(function(){const m=legalMoves().find(x=>x.f===${f}&&x.t===${t}&&(x.d||'')==='${d || ''}'&&x.pr===${!!pr});
        const k=posKey(),h=[zHi,zLo];const s=moveReason(m);
        if(posKey()!==k||zHi!==h[0]||zLo!==h[1])return 'BOARD CHANGED';return s;})()`);
    };
    const kings = [[8, 8, 'K', 0], [0, 0, 'K', 1]];
    const at = (r, c) => r * 9 + c;
    // a free rook
    eq(reason([...kings, [5, 4, 'G', 0], [4, 4, 'R', 1]], [], [at(5, 4), at(4, 4)]), '飛を、取り返される心配なく取れます');
    // defended rook taken by a silver
    eq(reason([...kings, [5, 3, 'S', 0], [4, 4, 'R', 1], [3, 4, 'G', 1]], [], [at(5, 3), at(4, 4)]), '取り返されても、価値の高い飛を取れるので得です');
    // a knight drop forking rook and gold
    eq(reason([...kings, [2, 3, 'R', 1], [2, 5, 'G', 1]], ['N'], [-1, at(4, 4), 'N']), '飛と金の両取りです');
    // check plus an attack on a rook
    eq(reason([[8, 8, 'K', 0], [0, 4, 'K', 1], [0, 0, 'R', 1]], ['B'], [-1, at(2, 2), 'B']), '王手をかけながら、飛も狙います');
    // plain check
    eq(reason([...kings], ['R'], [-1, at(5, 0), 'R']), '王手をかけます');
    // escape: our silver is attacked by a pawn and steps away
    eq(reason([...kings, [5, 4, 'S', 0], [4, 4, 'P', 1]], [], [at(5, 4), at(6, 5)]), '狙われているSを逃がします'.replace('S', '銀'));
    // defence: a gold drop behind a silver that a rook is about to win
    eq(reason([...kings, [5, 4, 'S', 0], [2, 4, 'R', 1]], ['G'], [-1, at(6, 4), 'G']), '狙われている銀を守ります');
    // a recapture does not save a silver from a pawn, so no such claim
    eq(reason([...kings, [5, 4, 'S', 0], [4, 4, 'P', 1]], ['G'], [-1, at(6, 4), 'G']), '');
    // the only attacker is pinned to its king by our lance, so the silver is not in danger and nothing "escapes"
    eq(reason([[8, 8, 'K', 0], [0, 2, 'K', 1], [5, 4, 'S', 0], [4, 2, 'G', 1], [7, 2, 'L', 0], [5, 1, 'P', 0]], [], [at(5, 1), at(4, 1)]), '');
    eq(reason([[8, 8, 'K', 0], [0, 2, 'K', 1], [5, 3, 'S', 0], [4, 2, 'G', 1], [7, 2, 'L', 0]], [], [at(5, 3), at(6, 4)]), '');
    // a quiet threat on an undefended gold
    eq(reason([...kings, [2, 2, 'G', 1]], ['L'], [-1, at(6, 2), 'L']), '次に７三の金を取る狙いです');
    // getting out of check
    eq(reason([[8, 4, 'K', 0], [0, 0, 'K', 1], [3, 4, 'R', 1]], [], [at(8, 4), at(8, 3)]), '王手を防ぎます');
    // mate
    eq(reason([[8, 8, 'K', 0], [0, 0, 'K', 1], [1, 5, 'R', 0], [3, 1, 'R', 0]], ['G'], [-1, at(0, 1), 'G']), 'これで詰みです');
    // nothing verifiable to say
    eq(reason([...kings, [6, 4, 'P', 0]], [], [at(6, 4), at(5, 4)]), '');
  });

  await test('coach mode: explaining a move never changes the position', async ({ ev }) => {
    ev('resetGame(true);');
    const bad = ev(`(function(){let bad=0,n=0,seed=7;const rnd=k=>{seed=(seed*1103515245+12345)&0x7fffffff;return (seed>>8)%k;};
      for(let ply=0;ply<80;ply++){const ms=genLegal('all');if(!ms.length)break;
        const k=posKey(),h=zHi+':'+zLo,t=turn;
        for(let j=0;j<8;j++){moveReason(ms[rnd(ms.length)]);n++;if(posKey()!==k||zHi+':'+zLo!==h||turn!==t)bad++;}
        const caps=ms.filter(x=>!x.d&&board[x.t]);const list=caps.length&&rnd(2)?caps:ms;applyMove(list[rnd(list.length)]);}
      return [bad,n>200];})()`);
    eq(bad, [0, true]);
  });

  await test('coach messages sit directly under the board, and the help text matches the level list', async ({ $, w }) => {
    // on narrow screens the side panel is far below the board, so the messages must not live there
    eq($('hintOut').closest('.boardArea') !== null, true);
    eq($('coachOut').closest('.boardArea') !== null, true);
    eq($('hand0').nextElementSibling.contains($('hintOut')), true);
    eq(w.document.querySelector('.card.hint').textContent.includes('難易度は' + $('level').options.length + '段階'), true);
  });

  await test('coach mode: switching it off during an evaluation shows nothing and the game goes on', async ({ $, w, ev }) => {
    $('level').value = 'beginner';
    $('coach').checked = true;
    ev('resetGame(true);coachKick();');
    await waitFor(() => $('hintOut').textContent.startsWith('指南'));
    ev(`(function(){const h=hintMove;doPlayerMove(legalMoves().find(x=>!(x.f===h.f&&x.t===h.t)));})()`);
    $('coach').checked = false;
    $('coach').dispatchEvent(new w.Event('change'));
    eq(await waitFor(() => ev('moveLog.length===2&&!thinking')), true, 'the AI must still reply');
    eq($('coachOut').textContent, '');
    eq(ev('coachSummary()'), '');
  });

  await test('new game: a game in progress needs a second press, a fresh board does not', async ({ $, w, ev }) => {
    const click = detail => $('btnNew').dispatchEvent(new w.MouseEvent('click', { bubbles: true, detail }));
    ev('resetGame(true);');
    click(1);
    eq($('btnNew').textContent, '新規対局');
    ev('doPlayerMove(legalMoves()[0]);');
    eq(await waitFor(() => ev('moveLog.length===2&&!thinking')), true);
    click(1);
    eq($('btnNew').textContent, '本当に？');
    eq(ev('moveLog.length'), 2);
    click(2);
    eq(ev('moveLog.length'), 2, 'a double-click must not discard the game');
    click(1);
    eq(ev('moveLog.length'), 0);
    eq($('btnNew').textContent, '新規対局');
  });

  await test('coach mode: a move played before the recommendation is ready is still rated', async ({ $, ev }) => {
    $('level').value = 'beginner';
    $('coach').checked = true;
    ev('resetGame(true);coachKick();');
    eq(ev('hintBusy'), true, 'the recommendation must still be in progress');
    // 7g-7f (the guide's first move) and a rook move that is not the engine's choice
    for (const [f, t, mark] of [[60, 51, 'good'], [70, 69, null]]) {
      if (ev('moveLog.length')) { ev('resetGame(true);coachKick();'); }
      ev(`doPlayerMove(legalMoves().find(x=>x.f===${f}&&x.t===${t}))`);
      eq(await waitFor(() => ev('moveLog.length===2&&!thinking')), true, 'the AI must reply');
      const out = $('coachOut').textContent;
      eq(/^[✓◎○△✕]/.test(out), true, 'rated: ' + out);
      eq(out.includes('間に合わ'), false);
      eq(ev('coachMarks[0]') !== undefined, true);
      if (mark) eq(ev('coachMarks[0]'), mark);
      eq(ev('moveLog.length'), 2);
      eq(ev('board[' + t + '] && board[' + t + '].o === 0'), true, 'the position after the move is kept');
    }
  });

  await test('coach mode: undo while a late evaluation runs leaves no rating behind', async ({ $, w, ev }) => {
    $('level').value = 'beginner';
    $('coach').checked = true;
    ev('resetGame(true);coachKick();doPlayerMove(legalMoves().find(x=>x.f===60&&x.t===51));');
    await waitFor(() => ev('thinking'));
    $('btnUndo').click();
    await new Promise(r => setTimeout(r, 1500));
    eq(ev('moveLog.length'), 0);
    eq(ev('coachMarks.filter(Boolean).length'), 0);
    eq(ev('board[60] && board[60].t'), 'P');
  });

  console.log(results.join('\n'));
  console.log(failed ? '\n' + failed + ' test(s) failed' : '\nall UI tests passed');
  process.exit(failed ? 1 : 0);
})();
