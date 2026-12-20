(function () {
  const STORAGE_KEY = 'warma_ledger_state_v1';
  const DATA = window.WARMA_DATA;
  const CHARTS = window.WARMA_CHARTS;
  const LLM = window.WARMA_LLM;
  const APP_VERSION_FALLBACK = '1.0.0';
  const GITHUB_REPO = 'umouyoumou-del/warma-ledger';
  const GITHUB_RELEASES_API = 'https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest';
  const GITHUB_REPO_URL = 'https://github.com/' + GITHUB_REPO;

  function createDefaultState() {
    const now = new Date();
    return {
      transactions: DATA.createSeedTransactions(),
      accounts: JSON.parse(JSON.stringify(DATA.DEFAULT_ACCOUNTS)),
      categories: JSON.parse(JSON.stringify(DATA.DEFAULT_CATEGORIES)),
      budget: { monthly: 3500 },
      theme: {
        presetId: 'warma_coral',
        darkMode: false,
        hideAmounts: false
      },
      companion: {
        name: '沃玛',
        userNickname: '小伙伴',
        customAvatar: '',
        systemPrompt: DATA.DEFAULT_WARMA_PROMPT
      },
      ai: {
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        model: 'deepseek-chat',
        discoveredModels: ['deepseek-chat', 'deepseek-reasoner'],
        temperature: 0.75,
        rounds: 12,
        maxTokens: 1500,
        customHeaders: '',
        stream: true,
        injectLedgerContext: true,
        autoBookFromChat: false,
        autoAiComment: true
      },
      update: {
        autoCheck: true,
        lastCheckTs: 0,
        skippedVersion: ''
      },
      chatMessages: [
        {
          id: 'welcome_1',
          role: 'assistant',
          thought: '',
          reply: '嗨嗨！我是你的专属财务小管家沃玛~ 🍮\n不管是日常记账、看图表分析花销，还是直接发消息对我说“今天午饭拉面26元用微信付”，我都能帮你整整齐齐记下来！\n（前往右下角「设置」即可接入 DeepSeek / OpenAI / Gemini / 硅基流动 / 本地 Ollama 等任意大模型 API 噢~）',
          accounting: [],
          ts: now.getTime()
        }
      ]
    };
  }

  let state = loadState();
  let activeTab = 'home';
  let homeMonthOffset = 0;
  let homePartitionType = 'expense';
  let latestReleaseInfo = null;
  let lastUpdateStatusText = '';
  let updateCheckInFlight = false;
  let insState = {
    period: 'month', // week | month | year | all
    offset: 0,
    type: 'expense', // expense | income | all
    view: 'charts', // charts | list
    listQuery: '',
    chartMode: 'line',
    selectedSlice: null,
    selectedTrendIdx: null
  };
  let isChatBusy = false;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      return {
        ...def,
        ...parsed,
        budget: { ...def.budget, ...(parsed.budget || {}) },
        theme: { ...def.theme, ...(parsed.theme || {}) },
        companion: { ...def.companion, ...(parsed.companion || {}) },
        ai: { ...def.ai, ...(parsed.ai || {}) },
        update: { ...def.update, ...(parsed.update || {}) },
        accounts: Array.isArray(parsed.accounts) && parsed.accounts.length ? parsed.accounts : def.accounts,
        categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : def.categories,
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : def.transactions,
        chatMessages: Array.isArray(parsed.chatMessages) && parsed.chatMessages.length ? parsed.chatMessages : def.chatMessages
      };
    } catch (_) {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      showToast('本地存储空间不足: ' + e.message);
    }
  }

  function haptic(ms) {
    if (window.AndroidBridge && window.AndroidBridge.vibrate) {
      window.AndroidBridge.vibrate(ms || 12);
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }
  window.__onNativeToast = showToast;

  function getAvatarSrc() {
    return state.companion.customAvatar || 'assets/ai_avatar.jpg';
  }

  function fmtMoney(val, signPrefix) {
    if (state.theme.hideAmounts) return '****';
    const n = Number(val || 0);
    const abs = Math.abs(n).toFixed(2);
    if (signPrefix === '+') return '+¥' + abs;
    if (signPrefix === '-') return '-¥' + abs;
    return (n < 0 ? '-¥' : '¥') + abs;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getThemePreset() {
    return DATA.THEME_PRESETS.find(p => p.id === state.theme.presetId) || DATA.THEME_PRESETS[0];
  }

  function applyTheme() {
    const preset = getThemePreset();
    const root = document.documentElement;
    root.style.setProperty('--primary', preset.primary);
    root.style.setProperty('--primary-light', preset.primaryLight);
    root.style.setProperty('--primary-dark', preset.primaryDark);
    root.style.setProperty('--expense', preset.primary);

    if (state.theme.darkMode) {
      root.setAttribute('data-theme-mode', 'dark');
      root.style.setProperty('--bg', '#151316');
      root.style.setProperty('--primary-soft', hexAlpha(preset.primary, 0.2));
      if (window.AndroidBridge && window.AndroidBridge.setSystemBars) {
        window.AndroidBridge.setSystemBars('#151316', '#201D22', false);
      }
    } else {
      root.removeAttribute('data-theme-mode');
      root.style.setProperty('--bg', preset.bg);
      root.style.setProperty('--primary-soft', preset.primarySoft);
      if (window.AndroidBridge && window.AndroidBridge.setSystemBars) {
        window.AndroidBridge.setSystemBars(preset.bg, '#FFFFFF', true);
      }
    }
  }

  function hexAlpha(hex, a) {
    const c = hex.replace('#', '');
    const n = parseInt(c, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function syncAvatars() {
    const src = getAvatarSrc();
    ['home-ai-avatar', 'home-tip-avatar', 'chat-top-avatar', 'set-ai-avatar-mini', 'cfg-avatar-preview'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.src = src;
    });
    document.getElementById('chat-top-name').textContent = state.companion.name || '沃玛';
  }

  // ================= MODAL HELPERS =================
  function openModal(title, htmlBuilder, onMount) {
    const backdrop = document.getElementById('modal-backdrop');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    titleEl.textContent = title;
    bodyEl.innerHTML = typeof htmlBuilder === 'function' ? htmlBuilder() : htmlBuilder;
    backdrop.classList.add('open');
    if (onMount) onMount(bodyEl);
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.remove('open');
  }

  window.__handleAndroidBack = function () {
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop.classList.contains('open')) {
      closeModal();
      return true;
    }
    if (activeTab !== 'home') {
      switchTab('home');
      return true;
    }
    return false;
  };

  // ================= TAB NAVIGATION =================
  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.tab-page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById('page-' + tab);
    if (target) target.classList.add('active');
    document.querySelectorAll('.nav-item').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    if (tab === 'home') renderHome();
    if (tab === 'insights') renderInsights();
    if (tab === 'chat') {
      renderChat();
      scrollToChatBottom();
    }
    if (tab === 'settings') renderSettings();
  }

  // ================= DASHBOARD / HOME =================
  function getTargetYearMonth(offset) {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { year: d.getFullYear(), month: d.getMonth() + 1, ym };
  }

  function renderHome() {
    syncAvatars();
    const { year, month, ym } = getTargetYearMonth(homeMonthOffset);
    const todayStr = DATA.fmtDate(new Date());
    const aiName = state.companion.name || '沃玛';
    const nick = state.companion.userNickname || '小伙伴';

    const hour = new Date().getHours();
    const timeGreet = hour < 6 ? '夜深啦' : (hour < 11 ? '早上好呀' : (hour < 14 ? '中午好呀' : (hour < 19 ? '下午好呀' : '晚上好呀')));
    document.getElementById('home-greeting-title').textContent = `${timeGreet}，${nick}~`;

    let mExp = 0, mInc = 0, todayExp = 0;
    const monthTxs = [];
    state.transactions.forEach(t => {
      const amt = Number(t.amount || 0);
      if (t.date === todayStr && t.type === 'expense') todayExp += amt;
      if ((t.date || '').startsWith(ym)) {
        monthTxs.push(t);
        if (t.type === 'expense') mExp += amt;
        else if (t.type === 'income') mInc += amt;
      }
    });

    const netWorth = state.accounts.reduce((s, a) => s + Number(a.balance || 0), 0);
    document.getElementById('home-month-label').textContent = `${year}年${month}月 支出`;
    document.getElementById('home-net-worth').textContent = `净资产 ${fmtMoney(netWorth)} ›`;
    document.getElementById('home-month-expense').textContent = fmtMoney(mExp);
    document.getElementById('home-month-income').textContent = fmtMoney(mInc);
    document.getElementById('home-month-balance').textContent = fmtMoney(mInc - mExp);
    document.getElementById('home-today-expense').textContent = fmtMoney(todayExp);

    // Mood & Greeting Sub based on budget
    const bgt = Number(state.budget.monthly || 0);
    const ratio = bgt > 0 ? mExp / bgt : 0;
    let moodEmoji = '🍮';
    let subText = `${aiName}正在帮你打理小金库 ✨`;
    if (bgt > 0) {
      if (ratio >= 1) {
        moodEmoji = '🚨';
        subText = `本月预算超支啦！${aiName}正抱紧你的小钱包~`;
      } else if (ratio >= 0.8) {
        moodEmoji = '😮';
        subText = `预算已用 ${Math.round(ratio * 100)}%，接下来要稍微克制一下下噢~`;
      } else if (mExp > 0) {
        const puddings = Math.max(1, Math.floor((bgt - mExp) / 12));
        moodEmoji = '✨';
        subText = `剩余预算还够换算成 ${puddings} 颗焦糖布丁！节奏超稳~`;
      }
    }
    document.getElementById('home-mood-dot').textContent = moodEmoji;
    document.getElementById('home-greeting-sub').textContent = subText;

    // Budget Ring
    const remain = bgt - mExp;
    document.getElementById('home-budget-remain').textContent = fmtMoney(remain);
    document.getElementById('home-budget-total').textContent = `总预算 ${fmtMoney(bgt)}`;
    document.getElementById('home-budget-spent').textContent = fmtMoney(mExp);
    document.getElementById('home-budget-pct').textContent = bgt > 0 ? Math.round(ratio * 100) + '%' : '--';
    const preset = getThemePreset();
    CHARTS.drawBudgetRing(document.getElementById('canvas-budget-ring'), mExp, bgt, {
      primary: preset.primary,
      textColor: state.theme.darkMode ? '#F6EFEF' : '#2B211F',
      trackColor: state.theme.darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(150,140,140,0.16)'
    });

    // Home partition (income/expense by category groups)
    renderHomePartition(monthTxs);

    // Channel overview (summary by each account/channel)
    renderChannelOverview(monthTxs);

    // Full-width 7-day spending curve at the bottom
    const curveLabels = [];
    const curveVals = [];
    let sum7d = 0;
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const dd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dStr = DATA.fmtDate(dd);
      const daySum = state.transactions
        .filter(t => t.date === dStr && t.type === 'expense')
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      curveVals.push(daySum);
      curveLabels.push(`${dd.getMonth() + 1}/${dd.getDate()}`);
      sum7d += daySum;
    }
    document.getElementById('home-7d-total').textContent = `近7日 ${fmtMoney(sum7d)} ›`;
    CHARTS.drawSpendCurve(document.getElementById('canvas-home-spend-curve'), curveLabels, curveVals, {
      height: 112,
      primary: preset.primary,
      textColor: state.theme.darkMode ? '#B7AAAC' : '#7A6A66',
      gridColor: state.theme.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(140,130,130,0.14)',
      dotBg: state.theme.darkMode ? '#201D22' : '#FFFFFF'
    });
  }

  function renderHomePartition(monthTxs) {
    document.querySelectorAll('#home-partition-tabs .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.ptype === homePartitionType);
    });
    let mExp = 0, mInc = 0;
    monthTxs.forEach(t => {
      if (t.type === 'expense') mExp += Number(t.amount || 0);
      else if (t.type === 'income') mInc += Number(t.amount || 0);
    });
    document.getElementById('home-partition-summary').innerHTML = `
      <div class="partition-summary-box expense"><span>本月总支出</span><b>${fmtMoney(mExp)}</b></div>
      <div class="partition-summary-box income"><span>本月总收入</span><b>${fmtMoney(mInc)}</b></div>
    `;
    const type = homePartitionType;
    const typed = monthTxs.filter(t => t.type === type);
    const total = typed.reduce((s, t) => s + Number(t.amount || 0), 0);
    const groupMap = new Map();
    typed.forEach(t => {
      const cat = state.categories.find(c => c.id === t.categoryId) || { id: 'other', name: '其他', group: '其他', color: '#90A4AE', icon: '✨' };
      const g = cat.group || '其他';
      const prev = groupMap.get(g) || { group: g, amount: 0, count: 0, color: cat.color || '#E85D56', icon: cat.icon || '✨' };
      prev.amount += Number(t.amount || 0);
      prev.count += 1;
      groupMap.set(g, prev);
    });
    const groups = Array.from(groupMap.values()).sort((a, b) => b.amount - a.amount);
    const maxAmt = Math.max(1, ...groups.map(g => g.amount));
    const listEl = document.getElementById('home-partition-list');
    if (!groups.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:12px 0;font-size:12.5px;">本月暂无${type === 'expense' ? '支出' : '收入'}分区数据</div>`;
      return;
    }
    listEl.innerHTML = groups.map(g => {
      const pct = total > 0 ? (g.amount / total) * 100 : 0;
      const barW = Math.max(4, (g.amount / maxAmt) * 100);
      return `
        <div class="partition-row" data-pgroup="${escapeHtml(g.group)}">
          <span class="partition-dot" style="background:${g.color};"></span>
          <div class="partition-main">
            <div class="partition-top">
              <span>${g.icon} ${escapeHtml(g.group)}<small>${g.count}笔</small></span>
              <span>${fmtMoney(g.amount)} <small style="color:var(--text-muted);font-weight:400;">${pct.toFixed(0)}%</small></span>
            </div>
            <div class="partition-track"><div class="partition-fill" style="width:${barW}%;background:${g.color};"></div></div>
          </div>
        </div>
      `;
    }).join('');
    listEl.querySelectorAll('.partition-row').forEach(row => {
      row.addEventListener('click', () => {
        const gname = row.dataset.pgroup;
        const groupTxs = typed.filter(t => {
          const c = state.categories.find(x => x.id === t.categoryId);
          return (c ? (c.group || '其他') : '其他') === gname;
        });
        openModal(`${gname} · 本月${type === 'expense' ? '支出' : '收入'} (${groupTxs.length}笔)`, () => `<div id="modal-partition-txs"></div>`, (body) => {
          renderTransactionGroups(body.querySelector('#modal-partition-txs'), groupTxs);
        });
      });
    });
  }

  function renderChannelOverview(monthTxs) {
    const wrap = document.getElementById('home-channel-overview');
    if (!wrap) return;
    let accountedExp = 0;
    monthTxs.forEach(t => { if (t.type === 'expense') accountedExp += Number(t.amount || 0); });
    const stats = state.accounts.map(acc => {
      let exp = 0, inc = 0, cnt = 0;
      monthTxs.forEach(t => {
        const amt = Number(t.amount || 0);
        if (t.type === 'expense' && t.accountId === acc.id) { exp += amt; cnt++; }
        else if (t.type === 'income' && t.accountId === acc.id) { inc += amt; cnt++; }
        else if (t.type === 'transfer' && (t.accountId === acc.id || t.toAccountId === acc.id)) { cnt++; }
      });
      return { acc, exp, inc, cnt };
    });
    wrap.innerHTML = stats.map(({ acc, exp, inc }) => {
      const share = accountedExp > 0 ? Math.min(100, (exp / accountedExp) * 100) : 0;
      return `
        <div class="channel-card" data-channel-id="${escapeHtml(acc.id)}">
          <div class="channel-card-top">
            <span class="channel-card-icon">${acc.icon || '💳'}</span>
            <span>${escapeHtml(acc.name)}</span>
          </div>
          <div class="channel-card-bal">${fmtMoney(acc.balance)}</div>
          <div class="channel-card-io">
            <span class="out">支 ${fmtMoney(exp)}</span>
            <span class="in">收 ${fmtMoney(inc)}</span>
          </div>
          <div class="partition-track" style="margin-top:7px;">
            <div class="partition-fill" style="width:${share > 0 ? Math.max(4, share) : 0}%;background:${acc.color || 'var(--primary)'};"></div>
          </div>
        </div>
      `;
    }).join('') + `
      <div class="channel-add-card" id="channel-add-card">
        <span style="font-size:20px;line-height:1;">＋</span>
        <span>管理 / 添加渠道</span>
      </div>
    `;
    wrap.querySelectorAll('.channel-card').forEach(card => {
      card.addEventListener('click', () => {
        const acc = state.accounts.find(a => a.id === card.dataset.channelId);
        const st = stats.find(x => x.acc.id === card.dataset.channelId);
        if (acc) openChannelDetailModal(acc, st, monthTxs);
      });
    });
    const addCard = wrap.querySelector('#channel-add-card');
    if (addCard) addCard.addEventListener('click', openAccountsModal);
  }

  function openChannelDetailModal(acc, st, monthTxs) {
    const list = monthTxs.filter(t => t.accountId === acc.id || t.toAccountId === acc.id);
    openModal(`${acc.icon || '💳'} ${acc.name} · 渠道概览`, () => `
      <div class="channel-detail-head">
        <span style="font-size:32px;">${acc.icon || '💳'}</span>
        <div style="flex:1;min-width:0;">
          <div style="font-size:12px;color:var(--text-sec);">当前余额</div>
          <div style="font-size:20px;font-weight:800;">${fmtMoney(acc.balance)}</div>
        </div>
        <div style="text-align:right;font-size:12px;color:var(--text-sec);">
          <div>本月支出 <b style="color:var(--primary);">${fmtMoney(st.exp)}</b></div>
          <div style="margin-top:3px;">本月收入 <b style="color:var(--income);">${fmtMoney(st.inc)}</b></div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span style="font-size:13px;font-weight:700;">本月关联账单 (${list.length}笔)</span>
        <button class="btn btn-soft" id="btn-channel-edit" style="padding:5px 11px;font-size:12px;">编辑渠道</button>
      </div>
      <div id="modal-channel-txs"></div>
    `, (body) => {
      renderTransactionGroups(body.querySelector('#modal-channel-txs'), list);
      body.querySelector('#btn-channel-edit').addEventListener('click', openAccountsModal);
    });
  }

  function renderTransactionGroups(container, txList) {
    if (!txList || !txList.length) {
      container.innerHTML = `
        <div class="card" style="text-align:center;padding:30px 16px;color:var(--text-sec);">
          <div style="font-size:32px;margin-bottom:8px;">📒</div>
          <div style="font-weight:700;">当前月份还没有账单记录</div>
          <div style="font-size:12px;margin-top:4px;">点击底部中间的「+」按钮，或在 AI 聊天里直接告诉${escapeHtml(state.companion.name || '沃玛')}吧~</div>
        </div>
      `;
      return;
    }
    const sorted = txList.slice().sort((a, b) => {
      const ka = (a.date || '') + ' ' + (a.time || '00:00');
      const kb = (b.date || '') + ' ' + (b.time || '00:00');
      return kb.localeCompare(ka);
    });

    const groups = new Map();
    sorted.forEach(tx => {
      const d = tx.date || '未知日期';
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(tx);
    });

    const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const avatarSrc = getAvatarSrc();
    let html = '';
    groups.forEach((items, dateStr) => {
      let dExp = 0, dInc = 0;
      items.forEach(t => {
        if (t.type === 'expense') dExp += Number(t.amount || 0);
        else if (t.type === 'income') dInc += Number(t.amount || 0);
      });
      const dt = new Date(dateStr + 'T00:00:00');
      const wk = isNaN(dt.getTime()) ? '' : weekNames[dt.getDay()];
      const summaryParts = [];
      if (dExp > 0) summaryParts.push(`支 ${fmtMoney(dExp)}`);
      if (dInc > 0) summaryParts.push(`收 ${fmtMoney(dInc)}`);

      html += `<div class="day-group">`;
      html += `<div class="day-header"><span><b>${escapeHtml(dateStr.slice(5))}</b> ${wk}</span><span>${summaryParts.join(' · ') || '转账'}</span></div>`;
      items.forEach(tx => {
        const cat = state.categories.find(c => c.id === tx.categoryId);
        const acc = state.accounts.find(a => a.id === tx.accountId);
        const toAcc = tx.toAccountId ? state.accounts.find(a => a.id === tx.toAccountId) : null;
        const isTransfer = tx.type === 'transfer';
        const icon = isTransfer ? '⇄' : (cat ? cat.icon : '✨');
        const color = isTransfer ? '#56B4E9' : (cat ? cat.color : '#E85D56');
        const title = isTransfer
          ? `${acc ? acc.name : '已删除账户'} → ${toAcc ? toAcc.name : '已删除账户'}`
          : (tx.note ? `${cat ? cat.name : '账单'} · ${tx.note}` : (cat ? cat.name : '其他'));
        const sign = tx.type === 'expense' ? '-' : (tx.type === 'income' ? '+' : '');
        html += `
          <div class="tx-item" data-tx-id="${escapeHtml(tx.id)}">
            <div class="cat-badge" style="background:${hexAlpha(color, 0.16)};color:${color};">${icon}</div>
            <div class="tx-main">
              <div class="tx-row1">
                <span class="tx-title">${escapeHtml(title)}</span>
                <span class="tx-amount ${tx.type}">${fmtMoney(tx.amount, sign)}</span>
              </div>
              <div class="tx-row2">
                <span>${escapeHtml(tx.time || '')}</span>
                <span>·</span>
                <span>${escapeHtml(acc ? acc.name : '已删除账户')}</span>
                ${cat ? `<span>· ${escapeHtml(cat.group || cat.name)}</span>` : ''}
              </div>
              ${tx.aiComment ? `
                <div class="tx-ai-comment">
                  <img src="${escapeHtml(avatarSrc)}" alt="AI" />
                  <span>${escapeHtml(tx.aiComment)}</span>
                </div>
              ` : ''}
            </div>
          </div>
        `;
      });
      html += `</div>`;
    });

    container.innerHTML = html;
    container.querySelectorAll('.tx-item').forEach(el => {
      el.addEventListener('click', () => {
        const tx = state.transactions.find(x => x.id === el.dataset.txId);
        if (tx) openTransactionModal(tx);
      });
    });
  }

  // ================= INSIGHTS / ANALYTICS CHARTS =================
  function getInsightsRange() {
    const now = new Date();
    if (insState.period === 'week') {
      const day = (now.getDay() + 6) % 7; // Mon=0
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day + insState.offset * 7);
      const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      const start = DATA.fmtDate(monday);
      const end = DATA.fmtDate(sunday);
      return {
        label: `${start.slice(5)} ~ ${end.slice(5)}`,
        start,
        end,
        daysCount: 7,
        bucketType: 'day',
        monday
      };
    }
    if (insState.period === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth() + insState.offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const lastDay = new Date(y, m + 1, 0).getDate();
      const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
      return {
        label: `${y}年${m + 1}月`,
        start: `${ym}-01`,
        end: `${ym}-${String(lastDay).padStart(2, '0')}`,
        daysCount: lastDay,
        bucketType: 'monthDay',
        year: y,
        month: m + 1,
        ym
      };
    }
    if (insState.period === 'year') {
      const y = now.getFullYear() + insState.offset;
      return {
        label: `${y}年度`,
        start: `${y}-01-01`,
        end: `${y}-12-31`,
        daysCount: 365,
        bucketType: 'yearMonth',
        year: y
      };
    }
    // all
    const dates = state.transactions.map(t => t.date).filter(Boolean).sort();
    const start = dates[0] || DATA.fmtDate(now);
    const end = dates[dates.length - 1] || DATA.fmtDate(now);
    const diffDays = Math.max(1, Math.round((new Date(end) - new Date(start)) / 86400000) + 1);
    return {
      label: '全部历史账单',
      start: '0000-01-01',
      end: '9999-12-31',
      daysCount: diffDays,
      bucketType: 'allMonth'
    };
  }

  function renderInsights() {
    const range = getInsightsRange();
    document.getElementById('ins-period-label').textContent = range.label;
    document.getElementById('btn-ins-prev').style.visibility = insState.period === 'all' ? 'hidden' : 'visible';
    document.getElementById('btn-ins-next').style.visibility = insState.period === 'all' ? 'hidden' : 'visible';

    document.querySelectorAll('#ins-period-tabs .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.period === insState.period);
    });
    document.querySelectorAll('#ins-mode-tabs .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === insState.view);
    });
    document.querySelectorAll('#ins-type-tabs .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.type === insState.type);
    });

    const isList = insState.view === 'list';
    const chartsEl = document.getElementById('ins-charts-view');
    const listWrapEl = document.getElementById('ins-list-view');
    const allTypeBtn = document.getElementById('ins-type-all-btn');
    if (chartsEl) chartsEl.style.display = isList ? 'none' : '';
    if (listWrapEl) listWrapEl.style.display = isList ? '' : 'none';
    if (allTypeBtn) allTypeBtn.style.display = isList ? '' : 'none';
    const viewHint = document.getElementById('ins-view-hint');
    if (viewHint) viewHint.textContent = isList ? '点击账单可编辑 / 删除' : '点击图表查看详情';

    if (isList) {
      renderInsightsList(range);
      return;
    }
    if (insState.type === 'all') insState.type = 'expense';
    document.querySelectorAll('#ins-type-tabs .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.type === insState.type);
    });

    const inRange = state.transactions.filter(t => t.date >= range.start && t.date <= range.end);
    const typed = inRange.filter(t => t.type === insState.type);

    const total = typed.reduce((s, t) => s + Number(t.amount || 0), 0);
    const maxSingle = typed.reduce((m, t) => Math.max(m, Number(t.amount || 0)), 0);
    const avg = total / Math.max(1, range.daysCount);

    document.getElementById('kpi-total-lbl').textContent = insState.type === 'expense' ? '总支出' : '总收入';
    document.getElementById('ins-pie-title').textContent = insState.type === 'expense' ? '支出分类占比图' : '收入来源占比图';
    document.getElementById('kpi-total').textContent = state.theme.hideAmounts ? '****' : ('¥' + total.toFixed(1));
    document.getElementById('kpi-avg').textContent = state.theme.hideAmounts ? '****' : ('¥' + avg.toFixed(1));
    document.getElementById('kpi-max').textContent = state.theme.hideAmounts ? '****' : ('¥' + maxSingle.toFixed(1));
    document.getElementById('kpi-count').textContent = typed.length + '笔';

    // Build category slices
    const catMap = new Map();
    typed.forEach(t => {
      const cat = state.categories.find(c => c.id === t.categoryId) || { id: 'other', name: '其他', icon: '✨', color: '#90A4AE' };
      const prev = catMap.get(cat.id) || { id: cat.id, name: cat.name, icon: cat.icon, color: cat.color, amount: 0, count: 0 };
      prev.amount += Number(t.amount || 0);
      prev.count += 1;
      catMap.set(cat.id, prev);
    });
    const slices = Array.from(catMap.values()).sort((a, b) => b.amount - a.amount);
    const paletteFallback = ['#E85D56', '#FF8C69', '#FFB74D', '#4DB6AC', '#56B4E9', '#B39DDB', '#FF85A2', '#90A4AE'];
    slices.forEach((s, i) => {
      if (insState.type === 'income' || i > 0) {
        // Give distinct readable hues when multiple categories share a group color
        if (slices.filter(x => x.color === s.color).length > 1) {
          s.color = paletteFallback[i % paletteFallback.length];
        }
      }
    });

    if (insState.selectedSlice != null && insState.selectedSlice >= slices.length) {
      insState.selectedSlice = null;
    }

    const preset = getThemePreset();
    const isDark = state.theme.darkMode;
    const donutCanvas = document.getElementById('canvas-cat-donut');
    CHARTS.drawCategoryDonut(donutCanvas, slices, insState.selectedSlice, {
      textColor: isDark ? '#F6EFEF' : '#2B211F',
      secColor: isDark ? '#B7AAAC' : '#7A6A66',
      cardBg: isDark ? '#211E24' : '#FFFFFF',
      centerLabel: insState.type === 'expense' ? '总支出' : '总收入'
    });
    donutCanvas.__currentSlices = slices;

    // Ranked category list
    const rankEl = document.getElementById('ins-cat-rank-list');
    if (!slices.length) {
      rankEl.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:12px;font-size:12.5px;">当前时段没有${insState.type === 'expense' ? '支出' : '收入'}记录</div>`;
    } else {
      rankEl.innerHTML = slices.map((s, idx) => {
        const pct = total > 0 ? (s.amount / total) * 100 : 0;
        return `
          <div class="rank-row" data-cat-id="${escapeHtml(s.id)}" data-idx="${idx}">
            <div class="cat-badge" style="width:34px;height:34px;font-size:16px;background:${hexAlpha(s.color, 0.16)};color:${s.color};">${s.icon}</div>
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;">
                <span>${escapeHtml(s.name)} <small style="color:var(--text-muted);font-weight:400;">(${s.count}笔 · ${pct.toFixed(1)}%)</small></span>
                <span style="font-weight:700;">${fmtMoney(s.amount)}</span>
              </div>
              <div class="rank-bar-track">
                <div class="rank-bar-fill" style="width:${Math.max(3, pct)}%;background:${s.color};"></div>
              </div>
            </div>
          </div>
        `;
      }).join('');
      rankEl.querySelectorAll('.rank-row').forEach(row => {
        row.addEventListener('click', () => {
          const catId = row.dataset.catId;
          const catTxs = typed.filter(t => t.categoryId === catId);
          const catObj = slices.find(s => s.id === catId);
          openModal(`${catObj ? catObj.icon + ' ' + catObj.name : '分类'} · 明细 (${catTxs.length}笔)`, () => `<div id="modal-cat-txs"></div>`, (body) => {
            renderTransactionGroups(body.querySelector('#modal-cat-txs'), catTxs);
          });
        });
      });
    }

    // Trend Series
    const labels = [];
    const expSeries = [];
    const incSeries = [];
    if (range.bucketType === 'day') {
      for (let i = 0; i < 7; i++) {
        const d = new Date(range.monday.getFullYear(), range.monday.getMonth(), range.monday.getDate() + i);
        const ds = DATA.fmtDate(d);
        labels.push(ds.slice(5));
        expSeries.push(sumByDatePrefix(inRange, ds, 'expense'));
        incSeries.push(sumByDatePrefix(inRange, ds, 'income'));
      }
    } else if (range.bucketType === 'monthDay') {
      for (let day = 1; day <= range.daysCount; day++) {
        const ds = `${range.ym}-${String(day).padStart(2, '0')}`;
        labels.push(`${day}日`);
        expSeries.push(sumByDatePrefix(inRange, ds, 'expense'));
        incSeries.push(sumByDatePrefix(inRange, ds, 'income'));
      }
    } else if (range.bucketType === 'yearMonth') {
      for (let m = 1; m <= 12; m++) {
        const ym = `${range.year}-${String(m).padStart(2, '0')}`;
        labels.push(`${m}月`);
        expSeries.push(sumByDatePrefix(inRange, ym, 'expense'));
        incSeries.push(sumByDatePrefix(inRange, ym, 'income'));
      }
    } else {
      const months = Array.from(new Set(inRange.map(t => (t.date || '').slice(0, 7)).filter(Boolean))).sort();
      const list = months.length ? months : [DATA.fmtDate(new Date()).slice(0, 7)];
      list.forEach(ym => {
        labels.push(ym);
        expSeries.push(sumByDatePrefix(inRange, ym, 'expense'));
        incSeries.push(sumByDatePrefix(inRange, ym, 'income'));
      });
    }

    const trendCanvas = document.getElementById('canvas-trend');
    CHARTS.drawTrendChart(trendCanvas, labels, expSeries, incSeries, insState.chartMode, insState.selectedTrendIdx, {
      primary: preset.primary,
      textColor: isDark ? '#F6EFEF' : '#2B211F',
      secColor: isDark ? '#B7AAAC' : '#7A6A66',
      gridColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(140,130,130,0.14)',
      tooltipText: isDark ? '#151316' : '#FFFFFF'
    });
    trendCanvas.__trendData = { labels, expSeries, incSeries };

    // Calendar Heatmap (uses active month if month view, otherwise current month)
    const calYear = range.year || new Date().getFullYear();
    const calMonth = range.month || (new Date().getMonth() + 1);
    renderCalendarHeatmap(calYear, calMonth);
  }

  function renderInsightsList(range) {
    const inRange = state.transactions.filter(t => t.date >= range.start && t.date <= range.end);
    const typed = insState.type === 'all' ? inRange : inRange.filter(t => t.type === insState.type);
    let expTotal = 0, incTotal = 0;
    inRange.forEach(t => {
      if (t.type === 'expense') expTotal += Number(t.amount || 0);
      else if (t.type === 'income') incTotal += Number(t.amount || 0);
    });

    const q = (insState.listQuery || '').trim().toLowerCase();
    const filtered = !q ? typed : typed.filter(t => {
      const cat = state.categories.find(c => c.id === t.categoryId);
      const acc = state.accounts.find(a => a.id === t.accountId);
      const toAcc = t.toAccountId ? state.accounts.find(a => a.id === t.toAccountId) : null;
      const hay = `${t.note || ''} ${cat ? cat.name : ''} ${cat ? cat.group : ''} ${acc ? acc.name : ''} ${toAcc ? toAcc.name : ''} ${t.amount} ${t.date} ${t.time || ''}`.toLowerCase();
      return hay.includes(q);
    });

    const summary = document.getElementById('ins-list-summary');
    if (summary) {
      summary.innerHTML = `共 <b>${filtered.length}</b> 笔 · 支出 <b style="color:var(--primary);">${fmtMoney(expTotal)}</b> · 收入 <b style="color:var(--income);">${fmtMoney(incTotal)}</b>`;
    }
    const listEl = document.getElementById('ins-tx-list');
    if (listEl) renderTransactionGroups(listEl, filtered);
  }

  function sumByDatePrefix(list, prefix, type) {
    let s = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].type === type && (list[i].date || '').startsWith(prefix)) {
        s += Number(list[i].amount || 0);
      }
    }
    return s;
  }

  function renderCalendarHeatmap(year, month) {
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    document.getElementById('ins-cal-title').textContent = `${year}年${month}月 消费日历热力图`;
    const grid = document.getElementById('ins-cal-grid');
    const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
    let html = weekdays.map(w => `<div class="cal-weekday">${w}</div>`).join('');

    const firstDay = new Date(year, month - 1, 1);
    const startPad = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayStr = DATA.fmtDate(new Date());
    const preset = getThemePreset();

    const dayTotals = {};
    let maxDay = 100;
    state.transactions.forEach(t => {
      if (t.type === 'expense' && (t.date || '').startsWith(ym)) {
        dayTotals[t.date] = (dayTotals[t.date] || 0) + Number(t.amount || 0);
        if (dayTotals[t.date] > maxDay) maxDay = dayTotals[t.date];
      }
    });

    for (let i = 0; i < startPad; i++) {
      html += `<div class="cal-cell empty"></div>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${ym}-${String(d).padStart(2, '0')}`;
      const amt = dayTotals[ds] || 0;
      const intensity = amt > 0 ? Math.min(0.82, 0.14 + (amt / maxDay) * 0.68) : 0;
      const bgStyle = amt > 0 ? `background:${hexAlpha(preset.primary, intensity)};color:${intensity > 0.5 ? '#fff' : 'var(--text)'};` : '';
      const isToday = ds === todayStr ? 'today' : '';
      html += `
        <div class="cal-cell ${isToday}" data-date="${ds}" style="${bgStyle}">
          <span>${d}</span>
          ${amt > 0 ? `<span class="cal-cell-amt">${state.theme.hideAmounts ? '**' : '¥' + Math.round(amt)}</span>` : ''}
        </div>
      `;
    }
    grid.innerHTML = html;
    grid.querySelectorAll('.cal-cell[data-date]').forEach(cell => {
      cell.addEventListener('click', () => {
        const ds = cell.dataset.date;
        const list = state.transactions.filter(t => t.date === ds);
        openModal(`${ds} 账单 (${list.length}笔)`, () => `
          <div style="margin-bottom:10px;text-align:right;">
            <button class="btn btn-soft" id="btn-cal-add-tx" style="padding:6px 12px;font-size:12px;">+ 补记该日账单</button>
          </div>
          <div id="modal-day-txs"></div>
        `, (body) => {
          renderTransactionGroups(body.querySelector('#modal-day-txs'), list);
          body.querySelector('#btn-cal-add-tx').addEventListener('click', () => {
            closeModal();
            openTransactionModal(null, ds);
          });
        });
      });
    });
  }

  // ================= QUICK ADD & EDIT TRANSACTION MODAL =================
  function openTransactionModal(editTx, presetDate) {
    haptic(10);
    const isEdit = !!editTx;
    let txType = isEdit ? editTx.type : 'expense';
    let selectedCatId = isEdit ? editTx.categoryId : '';
    let accountId = isEdit ? editTx.accountId : (state.accounts[0] ? state.accounts[0].id : '');
    let toAccountId = (isEdit && editTx.toAccountId) ? editTx.toAccountId : (state.accounts[1] ? state.accounts[1].id : accountId);
    let dateVal = isEdit ? editTx.date : (presetDate || DATA.fmtDate(new Date()));
    let timeVal = isEdit ? (editTx.time || '12:00') : new Date().toTimeString().slice(0, 5);
    let expr = isEdit ? String(editTx.amount) : '0';
    let noteVal = isEdit ? (editTx.note || '') : '';

    function ensureDefaultCat() {
      const pool = state.categories.filter(c => c.type === (txType === 'income' ? 'income' : 'expense'));
      if (!pool.some(c => c.id === selectedCatId)) {
        selectedCatId = pool[0] ? pool[0].id : '';
      }
    }
    ensureDefaultCat();

    openModal(isEdit ? '编辑账单' : '记一笔', () => `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div class="seg-control" id="tx-type-seg">
          <button class="seg-btn ${txType === 'expense' ? 'active' : ''}" data-t="expense">支出</button>
          <button class="seg-btn ${txType === 'income' ? 'active' : ''}" data-t="income">收入</button>
          <button class="seg-btn ${txType === 'transfer' ? 'active' : ''}" data-t="transfer">转账</button>
        </div>
        ${isEdit ? `<button class="btn btn-danger" id="btn-del-tx" style="padding:6px 12px;font-size:12px;">删除</button>` : ''}
      </div>

      <div id="tx-cat-area"></div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
        <div>
          <label class="form-label"><span id="lbl-acc-from">账户</span></label>
          <select class="form-select" id="tx-acc-from" style="padding:8px 10px;"></select>
        </div>
        <div id="box-acc-to" style="display:none;">
          <label class="form-label"><span>转入账户</span></label>
          <select class="form-select" id="tx-acc-to" style="padding:8px 10px;"></select>
        </div>
        <div id="box-tx-date">
          <label class="form-label"><span>日期</span></label>
          <input class="form-input" id="tx-date" type="date" value="${escapeHtml(dateVal)}" style="padding:7px 10px;" />
        </div>
      </div>

      <div class="calc-display-bar">
        <input class="calc-note-input" id="tx-note" type="text" placeholder="添加备注（如：草莓蛋糕、地铁）..." value="${escapeHtml(noteVal)}" />
        <div class="calc-expr" id="tx-expr">¥${escapeHtml(expr)}</div>
      </div>

      <div class="keypad" id="tx-keypad">
        <button class="key-btn" data-k="7">7</button>
        <button class="key-btn" data-k="8">8</button>
        <button class="key-btn" data-k="9">9</button>
        <button class="key-btn" data-k="clear" style="font-size:13px;color:var(--text-sec);">清零</button>
        <button class="key-btn" data-k="4">4</button>
        <button class="key-btn" data-k="5">5</button>
        <button class="key-btn" data-k="6">6</button>
        <button class="key-btn" data-k="+">+</button>
        <button class="key-btn" data-k="1">1</button>
        <button class="key-btn" data-k="2">2</button>
        <button class="key-btn" data-k="3">3</button>
        <button class="key-btn" data-k="-">-</button>
        <button class="key-btn" data-k=".">.</button>
        <button class="key-btn" data-k="0">0</button>
        <button class="key-btn" data-k="back">⌫</button>
        <button class="key-btn primary" data-k="done" id="btn-key-done">完成</button>
      </div>
    `, (body) => {
      const fromSel = body.querySelector('#tx-acc-from');
      const toSel = body.querySelector('#tx-acc-to');
      const accOpts = state.accounts.map(a => `<option value="${escapeHtml(a.id)}">${a.icon || ''} ${escapeHtml(a.name)} (¥${Number(a.balance).toFixed(0)})</option>`).join('');
      fromSel.innerHTML = accOpts;
      toSel.innerHTML = accOpts;
      if (!state.accounts.some(a => a.id === accountId)) accountId = state.accounts[0] ? state.accounts[0].id : '';
      if (!state.accounts.some(a => a.id === toAccountId)) toAccountId = state.accounts[1] ? state.accounts[1].id : accountId;
      fromSel.value = accountId;
      toSel.value = toAccountId;

      function refreshCatArea() {
        const area = body.querySelector('#tx-cat-area');
        const boxTo = body.querySelector('#box-acc-to');
        const lblFrom = body.querySelector('#lbl-acc-from');
        if (txType === 'transfer') {
          area.innerHTML = '';
          boxTo.style.display = 'block';
          lblFrom.textContent = '转出账户';
          return;
        }
        boxTo.style.display = 'none';
        lblFrom.textContent = '账户';
        ensureDefaultCat();
        const cats = state.categories.filter(c => c.type === txType);
        area.innerHTML = `<div class="cat-grid">` + cats.map(c => `
          <div class="cat-cell ${c.id === selectedCatId ? 'selected' : ''}" data-cid="${escapeHtml(c.id)}">
            <div class="cat-cell-icon" style="background:${hexAlpha(c.color, 0.16)};color:${c.color};">${c.icon}</div>
            <span class="cat-cell-name">${escapeHtml(c.name)}</span>
          </div>
        `).join('') + `
          <div class="cat-cell" data-add-cat="1">
            <div class="cat-cell-icon" style="background:var(--bg-input);color:var(--primary);">➕</div>
            <span class="cat-cell-name">新分类</span>
          </div>
        </div>`;
        area.querySelectorAll('.cat-cell[data-cid]').forEach(cell => {
          cell.addEventListener('click', () => {
            haptic(8);
            selectedCatId = cell.dataset.cid;
            refreshCatArea();
          });
        });
        const addBtn = area.querySelector('[data-add-cat]');
        if (addBtn) {
          addBtn.addEventListener('click', () => openCategoryManagerModal(txType));
        }
      }
      refreshCatArea();

      body.querySelectorAll('#tx-type-seg .seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          txType = btn.dataset.t;
          body.querySelectorAll('#tx-type-seg .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
          refreshCatArea();
        });
      });

      function evalExpr(s) {
        const cleaned = s.replace(/[^0-9.+\-]/g, '');
        const parts = cleaned.match(/[+\-]?\d+(?:\.\d+)?/g);
        if (!parts) return 0;
        return parts.reduce((sum, p) => sum + parseFloat(p), 0);
      }

      function updateExprUI() {
        const hasOp = /[+\-]/.test(expr.slice(1));
        body.querySelector('#tx-expr').textContent = '¥' + expr;
        body.querySelector('#btn-key-done').textContent = hasOp ? '=' : '完成';
      }

      body.querySelectorAll('#tx-keypad .key-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          haptic(10);
          const k = btn.dataset.k;
          if (k === 'clear') {
            expr = '0';
          } else if (k === 'back') {
            expr = expr.length > 1 ? expr.slice(0, -1) : '0';
          } else if (k === '+' || k === '-') {
            if (/[+\-.]$/.test(expr)) expr = expr.slice(0, -1) + k;
            else expr += k;
          } else if (k === '.') {
            const segs = expr.split(/[+\-]/);
            const last = segs[segs.length - 1];
            if (!last.includes('.')) expr += '.';
          } else if (k === 'done') {
            const hasOp = /[+\-]/.test(expr.slice(1));
            if (hasOp) {
              const val = Math.max(0, evalExpr(expr));
              expr = Number(val.toFixed(2)).toString();
              updateExprUI();
              return;
            }
            const finalAmt = Number(evalExpr(expr).toFixed(2));
            if (!(finalAmt > 0)) {
              showToast('请输入大于 0 的金额');
              return;
            }
            const fAcc = fromSel.value;
            const tAcc = toSel.value;
            if (txType === 'transfer' && fAcc === tAcc) {
              showToast('转出与转入账户不能相同');
              return;
            }
            const dVal = body.querySelector('#tx-date').value || DATA.fmtDate(new Date());
            const nVal = body.querySelector('#tx-note').value.trim();

            if (isEdit) {
              revertAccountEffect(editTx);
              editTx.type = txType;
              editTx.amount = finalAmt;
              editTx.categoryId = txType === 'transfer' ? 'system.transfer' : selectedCatId;
              editTx.accountId = fAcc;
              editTx.toAccountId = txType === 'transfer' ? tAcc : undefined;
              editTx.date = dVal;
              editTx.note = nVal;
              applyAccountEffect(editTx);
              saveState();
              closeModal();
              refreshActiveView();
              showToast('账单已更新');
            } else {
              const newTx = {
                id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                type: txType,
                amount: finalAmt,
                categoryId: txType === 'transfer' ? 'system.transfer' : selectedCatId,
                accountId: fAcc,
                toAccountId: txType === 'transfer' ? tAcc : undefined,
                date: dVal,
                time: timeVal,
                note: nVal,
                aiComment: ''
              };
              if (state.ai.autoAiComment && txType !== 'transfer') {
                newTx.aiComment = pickOfflineComment(newTx);
              }
              state.transactions.unshift(newTx);
              applyAccountEffect(newTx);
              saveState();
              closeModal();
              refreshActiveView();
              showToast('记账成功 ✨');
              if (state.ai.autoAiComment && txType !== 'transfer') {
                maybeGenerateLlmBillComment(newTx);
              }
            }
            return;
          } else {
            // digit
            if (expr === '0') expr = k;
            else {
              const segs = expr.split(/[+\-]/);
              const last = segs[segs.length - 1];
              if (last.includes('.') && last.split('.')[1].length >= 2) return;
              expr += k;
            }
          }
          updateExprUI();
        });
      });

      const delBtn = body.querySelector('#btn-del-tx');
      if (delBtn && isEdit) {
        delBtn.addEventListener('click', () => {
          revertAccountEffect(editTx);
          state.transactions = state.transactions.filter(x => x.id !== editTx.id);
          saveState();
          closeModal();
          refreshActiveView();
          showToast('已删除该笔账单');
        });
      }
    });
  }

  function applyAccountEffect(tx) {
    const amt = Number(tx.amount || 0);
    const acc = state.accounts.find(a => a.id === tx.accountId);
    if (tx.type === 'expense' && acc) acc.balance = Number((Number(acc.balance) - amt).toFixed(2));
    else if (tx.type === 'income' && acc) acc.balance = Number((Number(acc.balance) + amt).toFixed(2));
    else if (tx.type === 'transfer') {
      if (acc) acc.balance = Number((Number(acc.balance) - amt).toFixed(2));
      const toAcc = state.accounts.find(a => a.id === tx.toAccountId);
      if (toAcc) toAcc.balance = Number((Number(toAcc.balance) + amt).toFixed(2));
    }
  }

  function revertAccountEffect(tx) {
    const amt = Number(tx.amount || 0);
    const acc = state.accounts.find(a => a.id === tx.accountId);
    if (tx.type === 'expense' && acc) acc.balance = Number((Number(acc.balance) + amt).toFixed(2));
    else if (tx.type === 'income' && acc) acc.balance = Number((Number(acc.balance) - amt).toFixed(2));
    else if (tx.type === 'transfer') {
      if (acc) acc.balance = Number((Number(acc.balance) + amt).toFixed(2));
      const toAcc = state.accounts.find(a => a.id === tx.toAccountId);
      if (toAcc) toAcc.balance = Number((Number(toAcc.balance) - amt).toFixed(2));
    }
  }

  function pickOfflineComment(tx) {
    if (tx.type === 'income') {
      const arr = DATA.OFFLINE_COMMENTS.income;
      return arr[Math.floor(Math.random() * arr.length)];
    }
    if (Number(tx.amount) >= 200) {
      const arr = DATA.OFFLINE_COMMENTS.bigExpense;
      return arr[Math.floor(Math.random() * arr.length)];
    }
    const cat = state.categories.find(c => c.id === tx.categoryId);
    const g = cat ? cat.group : '';
    let pool = DATA.OFFLINE_COMMENTS.general;
    if (g === '饮食') pool = DATA.OFFLINE_COMMENTS.food;
    else if (g === '购物') pool = DATA.OFFLINE_COMMENTS.shopping;
    else if (g === '出行') pool = DATA.OFFLINE_COMMENTS.travel;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  async function maybeGenerateLlmBillComment(tx) {
    const isLocalOllama = /127\.0\.0\.1|localhost|192\.168\./.test(state.ai.baseUrl || '');
    if (!state.ai.baseUrl || !state.ai.model || (!state.ai.apiKey && !isLocalOllama)) return;
    try {
      const cat = state.categories.find(c => c.id === tx.categoryId);
      const prompt = `用户刚刚记了一笔${tx.type === 'income' ? '收入' : '支出'}：分类「${cat ? cat.name : '其他'}」，金额 ¥${tx.amount}，备注「${tx.note || '无'}」。请以${state.companion.name || '沃玛'}的身份给出一句35字以内的可爱暖心短评（直接输出短评正文，不要带XML标签）。`;
      const res = await LLM.streamChatCompletion(
        { ...state.ai, stream: false, maxTokens: 120 },
        [
          { role: 'system', content: `你是用户的专属财务伙伴${state.companion.name || '沃玛'}，说话幽默温暖，绝不说教。` },
          { role: 'user', content: prompt }
        ]
      );
      const clean = (res.content || '').replace(/<[^>]+>/g, '').trim();
      if (clean) {
        tx.aiComment = clean.slice(0, 90);
        saveState();
        if (activeTab === 'home') renderHome();
      }
    } catch (_) {}
  }

  // ================= AI CHAT & CONVERSATIONAL BOOKKEEPING =================
  function renderChat() {
    syncAvatars();
    const hasKey = !!(state.ai.apiKey || /127\.0\.0\.1|localhost|192\.168\./.test(state.ai.baseUrl || ''));
    const badge = document.getElementById('chat-model-badge');
    badge.textContent = hasKey && state.ai.model
      ? `🟢 已连接模型: ${state.ai.model} ›`
      : `🟠 当前为离线小助手 · 点击配置大模型 API ›`;

    const box = document.getElementById('chat-messages');
    const avatarSrc = getAvatarSrc();
    const userInitial = (state.companion.userNickname || '我').slice(0, 1);

    box.innerHTML = state.chatMessages.map(m => {
      if (m.role === 'user') {
        return `
          <div class="msg-row user">
            <div class="msg-user-badge">${escapeHtml(userInitial)}</div>
            <div class="msg-bubble">${escapeHtml(m.content).replace(/\n/g, '<br/>')}</div>
          </div>
        `;
      }
      const thoughtHtml = m.thought ? `
        <details class="thought-box">
          <summary>💭 查看${escapeHtml(state.companion.name || '沃玛')}的思考过程</summary>
          <div class="thought-content">${escapeHtml(m.thought)}</div>
        </details>
      ` : '';

      let billsHtml = '';
      if (Array.isArray(m.accounting) && m.accounting.length > 0) {
        billsHtml = `<div class="chat-bill-card">` +
          `<div style="font-size:11.5px;font-weight:700;color:var(--primary);margin-bottom:4px;">📒 识别到 ${m.accounting.length} 笔账单</div>` +
          m.accounting.map(item => `
            <div class="chat-bill-row">
              <span>${item.type === 'income' ? '🟢 收入' : '🔴 支出'} · <b>${escapeHtml(item.categoryName || '日常')}</b>${item.note ? ' (' + escapeHtml(item.note) + ')' : ''}</span>
              <b>¥${Number(item.amount).toFixed(2)}</b>
            </div>
          `).join('') +
          (m.recorded
            ? `<button class="chat-bill-btn recorded" disabled>✓ 已记入账本</button>`
            : `<button class="chat-bill-btn" data-record-msg="${escapeHtml(m.id)}">一键确认记入账本</button>`)
        + `</div>`;
      }

      return `
        <div class="msg-row assistant" id="msg-${escapeHtml(m.id)}">
          <img class="msg-avatar" src="${escapeHtml(avatarSrc)}" alt="AI" />
          <div class="msg-bubble">
            ${thoughtHtml}
            <div class="msg-reply-text">${escapeHtml(m.reply || (m.streaming ? '正在思考中...' : '')).replace(/\n/g, '<br/>')}</div>
            ${billsHtml}
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('[data-record-msg]').forEach(btn => {
      btn.addEventListener('click', () => {
        const msgObj = state.chatMessages.find(x => x.id === btn.dataset.recordMsg);
        if (msgObj && !msgObj.recorded) {
          commitChatAccountingItems(msgObj);
        }
      });
    });
  }

  function scrollToChatBottom() {
    const box = document.getElementById('chat-messages');
    if (box) box.scrollTop = box.scrollHeight;
  }

  function commitChatAccountingItems(msgObj) {
    if (!msgObj || !Array.isArray(msgObj.accounting) || msgObj.recorded) return;
    const today = DATA.fmtDate(new Date());
    const nowTime = new Date().toTimeString().slice(0, 5);
    let count = 0;

    msgObj.accounting.forEach(item => {
      const amt = Number(item.amount || 0);
      if (!(amt > 0)) return;
      const type = item.type === 'income' ? 'income' : 'expense';
      const pool = state.categories.filter(c => c.type === type);
      let matchedCat = pool.find(c => c.name === item.categoryName)
        || pool.find(c => (item.categoryName || '').includes(c.name) || c.name.includes(item.categoryName || ''))
        || pool[pool.length - 1];
      let matchedAcc = state.accounts.find(a => a.name === item.accountName)
        || state.accounts.find(a => (item.accountName || '').includes(a.name.slice(0, 2)))
        || state.accounts[0];

      const tx = {
        id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type,
        amount: Number(amt.toFixed(2)),
        categoryId: matchedCat ? matchedCat.id : 'expense.other.other',
        accountId: matchedAcc ? matchedAcc.id : 'acc.wechat',
        date: /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') ? item.date : today,
        time: nowTime,
        note: item.note || item.categoryName || '',
        aiComment: `由${state.companion.name || '沃玛'}从聊天对话中帮你自动登记~`
      };
      state.transactions.unshift(tx);
      applyAccountEffect(tx);
      count++;
    });

    msgObj.recorded = true;
    saveState();
    renderChat();
    haptic(15);
    showToast(`已成功入账 ${count} 笔记录 ✨`);
  }

  function buildOfflineSmartReply(userText) {
    const today = DATA.fmtDate(new Date());
    const ym = today.slice(0, 7);
    let mExp = 0, mInc = 0;
    state.transactions.forEach(t => {
      if ((t.date || '').startsWith(ym)) {
        if (t.type === 'expense') mExp += Number(t.amount || 0);
        if (t.type === 'income') mInc += Number(t.amount || 0);
      }
    });

    // Detect simple natural language expense/income offline
    const amtMatch = userText.match(/(\d+(?:\.\d{1,2})?)\s*(?:元|块|rmb|刀)?/i);
    const isIncome = /(收到|发了|工资|稿费|奖金|收入|进账|报销|红包)/.test(userText) && !/(发红包|给)/.test(userText);
    const hasSpendVerb = /(花|买|吃|喝|付|打车|地铁|午饭|早饭|晚饭|奶茶|火锅|消费|收入|工资|稿费|到账)/.test(userText);

    if (amtMatch && hasSpendVerb) {
      const amount = parseFloat(amtMatch[1]);
      let catName = isIncome ? '薪资' : '其他支出';
      if (/早饭|早餐|包子|豆浆/.test(userText)) catName = '早餐';
      else if (/午饭|午餐|面|饭|麻辣烫/.test(userText)) catName = '午餐';
      else if (/晚饭|晚餐|火锅|烧烤/.test(userText)) catName = '晚餐';
      else if (/奶茶|咖啡|下午茶|布丁/.test(userText)) catName = '下午茶';
      else if (/打车|滴滴|出租/.test(userText)) catName = '打车';
      else if (/地铁|公交/.test(userText)) catName = '地铁公交';
      else if (/游戏|周边/.test(userText)) catName = '游戏周边';
      else if (/稿费|副业/.test(userText)) catName = '副业稿费';
      else if (/红包/.test(userText)) catName = isIncome ? '红包礼金' : '礼物红包';

      let accName = '微信零钱';
      if (/支付宝|花呗/.test(userText)) accName = '支付宝';
      else if (/银行卡|储蓄卡|招行/.test(userText)) accName = '储蓄银行卡';
      else if (/现金/.test(userText)) accName = '现金小荷包';

      return {
        thought: '当前未填写云端大模型 API Key，使用本地规则引擎提取账单要素。',
        reply: `捕捉到一笔${isIncome ? '开心进账' : '日常花销'}啦！(${catName} ¥${amount.toFixed(2)}，${accName})~ 🍮\n点击下方卡片按钮就能直接写进账本！如果你在「设置」里填好大模型 API Key，我还能结合整个账本给你做更深度有趣的对话噢~`,
        accountingItems: [{
          type: isIncome ? 'income' : 'expense',
          amount,
          categoryName: catName,
          accountName: accName,
          note: userText.slice(0, 24),
          date: today
        }]
      };
    }

    const remain = Number(state.budget.monthly || 0) - mExp;
    const puddings = Math.max(0, Math.floor(remain / 12));
    return {
      thought: '离线模式实时汇总本地账本数据。',
      reply: `我翻了翻你的小账本：本月目前总支出 ¥${mExp.toFixed(2)}，总收入 ¥${mInc.toFixed(2)}，预算还剩 ¥${remain.toFixed(2)}（大约相当于 ${puddings} 颗焦糖布丁~）🍮\n提示：目前还没有填入大模型 API Key，去右下角「设置 → 大模型 API 接入配置」填入 DeepSeek / OpenAI / Gemini / 硅基流动或本地 Ollama 地址后，就能解锁完整大模型自由对话啦！`,
      accountingItems: []
    };
  }

  async function handleSendChat(customPrompt) {
    if (isChatBusy) return;
    const input = document.getElementById('chat-input');
    const text = (customPrompt != null ? customPrompt : input.value).trim();
    if (!text) return;
    if (customPrompt == null) {
      input.value = '';
      input.style.height = '40px';
    }

    haptic(10);
    const userMsg = {
      id: 'u_' + Date.now(),
      role: 'user',
      content: text,
      ts: Date.now()
    };
    const botMsg = {
      id: 'a_' + (Date.now() + 1),
      role: 'assistant',
      thought: '',
      reply: '',
      accounting: [],
      recorded: false,
      streaming: true,
      ts: Date.now()
    };
    state.chatMessages.push(userMsg, botMsg);
    saveState();
    renderChat();
    scrollToChatBottom();

    const isLocalNoKey = /127\.0\.0\.1|localhost|192\.168\./.test(state.ai.baseUrl || '');
    if (!state.ai.baseUrl || !state.ai.model || (!state.ai.apiKey && !isLocalNoKey)) {
      const off = buildOfflineSmartReply(text);
      botMsg.thought = off.thought;
      botMsg.reply = off.reply;
      botMsg.accounting = off.accountingItems;
      botMsg.streaming = false;
      if (state.ai.autoBookFromChat && botMsg.accounting.length) {
        commitChatAccountingItems(botMsg);
      }
      saveState();
      renderChat();
      scrollToChatBottom();
      return;
    }

    isChatBusy = true;
    document.getElementById('btn-chat-send').disabled = true;
    try {
      const sysPrompt = LLM.buildLedgerSystemContext(state);
      const maxHistory = Math.max(0, Number(state.ai.rounds || 12)) * 2;
      const priorMsgs = state.chatMessages
        .slice(0, -2)
        .filter(m => m.id !== 'welcome_1')
        .slice(-maxHistory)
        .map(m => ({
          role: m.role,
          content: m.role === 'user' ? m.content : (m.reply || '')
        }));

      const apiMessages = [
        { role: 'system', content: sysPrompt },
        ...priorMsgs,
        { role: 'user', content: text }
      ];

      const finalOut = await LLM.streamChatCompletion(state.ai, apiMessages, (liveContent, liveReasoning) => {
        const parsed = LLM.parseTaggedResponse(liveContent, liveReasoning);
        botMsg.thought = parsed.thought;
        botMsg.reply = parsed.reply || (parsed.thought ? '正在组织回复...' : '...');
        const rowEl = document.getElementById('msg-' + botMsg.id);
        if (rowEl) {
          const repEl = rowEl.querySelector('.msg-reply-text');
          if (repEl) repEl.innerHTML = escapeHtml(botMsg.reply).replace(/\n/g, '<br/>');
        }
        scrollToChatBottom();
      });

      const parsed = LLM.parseTaggedResponse(finalOut.content, finalOut.reasoning);
      botMsg.thought = parsed.thought;
      botMsg.reply = parsed.reply || finalOut.content || '(模型未返回文本)';
      botMsg.accounting = parsed.accountingItems;
      botMsg.streaming = false;

      if (state.ai.autoBookFromChat && botMsg.accounting.length > 0) {
        commitChatAccountingItems(botMsg);
      }
    } catch (err) {
      botMsg.streaming = false;
      botMsg.reply = `⚠️ 大模型请求遇到问题：${err.message}\n请检查「设置 → 大模型 API 接入配置」中的 Base URL、API Key 与模型名称是否正确。`;
    } finally {
      isChatBusy = false;
      document.getElementById('btn-chat-send').disabled = false;
      saveState();
      renderChat();
      scrollToChatBottom();
    }
  }

  // ================= SETTINGS & LLM CONFIGURATION =================
  function renderSettings() {
    syncAvatars();
    const curVer = getAppVersion();
    const verBadge = document.getElementById('set-app-version-badge');
    const verRow = document.getElementById('set-current-ver');
    if (verBadge) verBadge.textContent = 'v' + curVer;
    if (verRow) verRow.textContent = 'v' + curVer;
    const autoUpdSw = document.getElementById('sw-auto-update');
    if (autoUpdSw) autoUpdSw.checked = !!(state.update && state.update.autoCheck);
    const updStatusEl = document.getElementById('update-status-text');
    if (updStatusEl) {
      if (lastUpdateStatusText) {
        updStatusEl.textContent = lastUpdateStatusText;
      } else if (state.update && state.update.lastCheckTs) {
        updStatusEl.textContent = '上次检查：' + formatUpdateTime(state.update.lastCheckTs);
      } else {
        updStatusEl.textContent = '上次检查：尚未检查';
      }
    }
    const provSel = document.getElementById('cfg-provider');
    provSel.innerHTML = DATA.LLM_PROVIDER_PRESETS.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
    provSel.value = state.ai.provider || 'custom';

    document.getElementById('cfg-base-url').value = state.ai.baseUrl || '';
    document.getElementById('cfg-api-key').value = state.ai.apiKey || '';
    document.getElementById('cfg-model').value = state.ai.model || '';
    document.getElementById('cfg-temp').value = state.ai.temperature ?? 0.75;
    document.getElementById('cfg-rounds').value = state.ai.rounds ?? 12;
    document.getElementById('cfg-max-tokens').value = state.ai.maxTokens ?? 1500;
    document.getElementById('cfg-headers').value = state.ai.customHeaders || '';

    document.getElementById('sw-stream').checked = !!state.ai.stream;
    document.getElementById('sw-context').checked = !!state.ai.injectLedgerContext;
    document.getElementById('sw-auto-book').checked = !!state.ai.autoBookFromChat;
    document.getElementById('sw-auto-comment').checked = !!state.ai.autoAiComment;
    document.getElementById('sw-dark-mode').checked = !!state.theme.darkMode;

    document.getElementById('cfg-ai-name').value = state.companion.name || '沃玛';
    document.getElementById('cfg-user-nick').value = state.companion.userNickname || '小伙伴';
    document.getElementById('cfg-system-prompt').value = state.companion.systemPrompt || DATA.DEFAULT_WARMA_PROMPT;

    const pill = document.getElementById('llm-status-pill');
    const hasKey = !!(state.ai.apiKey || /127\.0\.0\.1|localhost|192\.168\./.test(state.ai.baseUrl || ''));
    if (hasKey && state.ai.model) {
      pill.textContent = '已就绪 · ' + state.ai.model;
      pill.style.background = 'var(--income-soft)';
      pill.style.color = 'var(--income)';
    } else {
      pill.textContent = '待填写 API Key';
      pill.style.background = 'var(--bg-input)';
      pill.style.color = 'var(--text-sec)';
    }

    renderModelChips();
    renderThemeSwatches();
  }

  function renderModelChips() {
    const wrap = document.getElementById('cfg-model-chips');
    const list = (state.ai.discoveredModels || []).slice(0, 14);
    wrap.innerHTML = list.map(m => `
      <span class="prompt-chip" data-pick-model="${escapeHtml(m)}" style="padding:4px 10px;font-size:11.5px;${m === state.ai.model ? 'background:var(--primary-soft);color:var(--primary);font-weight:700;border-color:var(--primary);' : ''}">${escapeHtml(m)}</span>
    `).join('');
    wrap.querySelectorAll('[data-pick-model]').forEach(chip => {
      chip.addEventListener('click', () => {
        document.getElementById('cfg-model').value = chip.dataset.pickModel;
        state.ai.model = chip.dataset.pickModel;
        renderModelChips();
      });
    });
  }

  function renderThemeSwatches() {
    const box = document.getElementById('theme-swatches');
    box.innerHTML = DATA.THEME_PRESETS.map(p => `
      <div class="swatch ${p.id === state.theme.presetId ? 'active' : ''}" data-theme-id="${p.id}" title="${escapeHtml(p.name)}" style="background:${p.primary};"></div>
    `).join('');
    box.querySelectorAll('.swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        state.theme.presetId = sw.dataset.themeId;
        applyTheme();
        saveState();
        renderThemeSwatches();
        showToast('主题已切换');
      });
    });
  }

  function readLlmFormIntoState() {
    state.ai.provider = document.getElementById('cfg-provider').value;
    state.ai.baseUrl = document.getElementById('cfg-base-url').value.trim();
    state.ai.apiKey = document.getElementById('cfg-api-key').value.trim();
    state.ai.model = document.getElementById('cfg-model').value.trim();
    state.ai.temperature = parseFloat(document.getElementById('cfg-temp').value) || 0.75;
    state.ai.rounds = parseInt(document.getElementById('cfg-rounds').value, 10) || 12;
    state.ai.maxTokens = parseInt(document.getElementById('cfg-max-tokens').value, 10) || 1500;
    state.ai.customHeaders = document.getElementById('cfg-headers').value.trim();
  }

  // ================= GITHUB RELEASES AUTO UPDATE =================
  function getAppVersion() {
    try {
      if (window.AndroidBridge && window.AndroidBridge.getAppVersionName) {
        const v = window.AndroidBridge.getAppVersionName();
        if (v) return String(v).replace(/^v/i, '');
      }
    } catch (_) {}
    return APP_VERSION_FALLBACK;
  }

  function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split(/[.\-+]/).map(x => parseInt(x, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split(/[.\-+]/).map(x => parseInt(x, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da > db) return 1;
      if (da < db) return -1;
    }
    return 0;
  }

  function formatUpdateTime(ts) {
    try {
      const d = new Date(ts);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${y}-${m}-${day} ${hh}:${mm}`;
    } catch (_) {
      return '';
    }
  }

  function setUpdateStatusText(text) {
    lastUpdateStatusText = text || '';
    const el = document.getElementById('update-status-text');
    if (el) el.textContent = text || '';
  }

  function openExternalUrl(url) {
    if (window.AndroidBridge && window.AndroidBridge.openUrl) {
      window.AndroidBridge.openUrl(url);
    } else {
      window.open(url, '_blank');
    }
  }

  window.__onNativeUpdateProgress = function (pct, downloaded, total, stage) {
    const wrap = document.getElementById('update-progress-wrap');
    const bar = document.getElementById('update-progress-bar');
    const pctEl = document.getElementById('update-progress-pct');
    const lbl = document.getElementById('update-progress-label');
    const p = Math.max(0, Math.min(100, Number(pct || 0)));
    if (wrap) wrap.style.display = 'block';
    if (bar) bar.style.width = p.toFixed(1) + '%';
    if (pctEl) pctEl.textContent = p.toFixed(0) + '%';
    if (lbl) {
      if (stage === 'downloaded') lbl.textContent = '下载完成，准备安装...';
      else if (stage === 'installing') lbl.textContent = '已下载完成，正在调起安装器...';
      else {
        const dlMb = total > 0 ? (Number(downloaded) / 1048576).toFixed(2) + ' / ' + (Number(total) / 1048576).toFixed(2) + ' MB' : '';
        lbl.textContent = '正在下载安装包...' + (dlMb ? ' ' + dlMb : '');
      }
    }
  };

  window.__onNativeUpdateStatus = function (code, message) {
    const msgEl = document.getElementById('update-status-msg');
    const btn = document.getElementById('btn-update-install');
    const wrap = document.getElementById('update-progress-wrap');
    const lbl = document.getElementById('update-progress-label');
    const bar = document.getElementById('update-progress-bar');
    const pctEl = document.getElementById('update-progress-pct');

    if (code === 'permission_required') {
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.textContent = '请在系统页面允许「沃玛记账」安装未知来源应用，授权返回后将自动开始下载。';
      }
      if (btn) { btn.disabled = true; btn.textContent = '等待授权...'; }
      return;
    }
    if (code === 'downloading') {
      if (wrap) wrap.style.display = 'block';
      if (lbl) lbl.textContent = '正在下载安装包...';
      if (btn) { btn.disabled = true; btn.textContent = '下载中...'; }
      if (msgEl) msgEl.style.display = 'none';
      return;
    }
    if (code === 'downloaded' || code === 'installing') {
      if (wrap) wrap.style.display = 'block';
      if (bar) bar.style.width = '100%';
      if (pctEl) pctEl.textContent = '100%';
      if (lbl) lbl.textContent = code === 'installing' ? '已调起安装器，请按系统提示完成更新' : '下载完成，正在调起安装器...';
      if (btn) { btn.disabled = true; btn.textContent = code === 'installing' ? '已调起安装器' : '准备安装...'; }
      if (code === 'installing' && msgEl) {
        msgEl.style.display = 'block';
        msgEl.textContent = '已打开系统安装界面，请按提示完成安装。安装完成后重新打开应用即可使用新版本。';
      }
      return;
    }
    if (code === 'error' || code === 'permission_denied') {
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.textContent = '更新失败：' + (message || '未知错误');
      }
      if (btn) { btn.disabled = false; btn.textContent = '重试下载安装'; }
    }
  };

  function showUpdateModal(release) {
    const sizeText = release.assetSize > 0 ? ` (${(release.assetSize / 1048576).toFixed(2)} MB)` : '';
    openModal(`发现新版本 v${release.version}`, () => `
      <div style="font-size:12.5px;color:var(--text-sec);margin-bottom:10px;">
        当前版本 v${getAppVersion()} · 发布日期 ${escapeHtml(release.publishedAt || '未知')}
      </div>
      <div class="update-notes-box">${escapeHtml(release.notes || '暂无更新说明')}</div>
      <div style="font-size:12px;color:var(--text-sec);margin-bottom:10px;">
        安装包：${escapeHtml(release.assetName || '未找到 APK 资源')}${sizeText}
      </div>
      <div id="update-progress-wrap" style="display:none;margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-sec);margin-bottom:4px;">
          <span id="update-progress-label">准备下载...</span>
          <span id="update-progress-pct">0%</span>
        </div>
        <div class="update-progress-track"><div class="update-progress-fill" id="update-progress-bar" style="width:0%;"></div></div>
      </div>
      <div id="update-status-msg" style="display:none;margin-bottom:10px;padding:9px 11px;border-radius:11px;background:var(--bg-input);font-size:12px;color:var(--text-sec);line-height:1.5;"></div>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-outline" id="btn-update-later" style="flex:1;">稍后</button>
        <button class="btn btn-primary" id="btn-update-install" style="flex:1.4;" ${release.assetUrl ? '' : 'disabled'}>${release.assetUrl ? '⬇️ 下载并安装' : '暂无安装包'}</button>
      </div>
    `, (body) => {
      const laterBtn = body.querySelector('#btn-update-later');
      const installBtn = body.querySelector('#btn-update-install');
      if (laterBtn) {
        laterBtn.addEventListener('click', () => {
          state.update.skippedVersion = release.version;
          saveState();
          closeModal();
        });
      }
      if (installBtn) {
        installBtn.addEventListener('click', () => {
          if (!release.assetUrl) {
            openExternalUrl(release.htmlUrl);
            return;
          }
          if (!window.AndroidBridge || !window.AndroidBridge.installUpdateApk) {
            openExternalUrl(release.assetUrl);
            showToast('已打开安装包下载链接，下载后手动安装即可');
            return;
          }
          installBtn.disabled = true;
          installBtn.textContent = '准备下载...';
          const wrap = document.getElementById('update-progress-wrap');
          if (wrap) wrap.style.display = 'block';
          window.AndroidBridge.installUpdateApk(release.assetUrl, release.assetName || 'warma-ledger-update.apk');
        });
      }
    });
  }

  async function checkGithubUpdate(silent) {
    if (updateCheckInFlight) return;
    updateCheckInFlight = true;
    if (!silent) setUpdateStatusText('正在连接 GitHub 检查更新...');
    try {
      const headers = {
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'WarmaLedger-Android'
      };
      const res = await LLM.httpRequest('GET', GITHUB_RELEASES_API, headers, null, 20000);
      if (res.status !== 200) {
        if (res.status === 404) throw new Error('仓库尚未发布任何发行版');
        if (res.status === 403) throw new Error('GitHub API 请求频率受限，请稍后再试');
        throw new Error('GitHub 返回 HTTP ' + res.status);
      }
      let data;
      try {
        data = JSON.parse(res.body || '{}');
      } catch (_) {
        throw new Error('GitHub 返回的数据格式异常');
      }
      const tag = String(data.tag_name || '').replace(/^v/i, '');
      if (!tag) throw new Error('未获取到发行版本号');
      if (!state.update) state.update = { autoCheck: true, lastCheckTs: 0, skippedVersion: '' };
      state.update.lastCheckTs = Date.now();
      saveState();

      const currentVer = getAppVersion();
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const apkAsset = assets.find(a => /\.apk$/i.test(a.name || '')) || null;
      const release = {
        version: tag,
        name: data.name || ('v' + tag),
        notes: data.body || '',
        publishedAt: data.published_at ? String(data.published_at).slice(0, 10) : '',
        htmlUrl: data.html_url || (GITHUB_REPO_URL + '/releases/latest'),
        assetUrl: apkAsset ? apkAsset.browser_download_url : '',
        assetName: apkAsset ? apkAsset.name : '',
        assetSize: apkAsset ? Number(apkAsset.size || 0) : 0
      };
      latestReleaseInfo = release;

      if (compareSemver(tag, currentVer) > 0) {
        setUpdateStatusText(`发现新版本 v${tag}（当前 v${currentVer}）`);
        if (!silent || state.update.skippedVersion !== tag) {
          showUpdateModal(release);
        }
        if (!silent) showToast(`发现新版本 v${tag}`);
      } else {
        setUpdateStatusText(`已是最新版本 v${currentVer}`);
        if (!silent) showToast('当前已是最新版本 ✨');
      }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      if (!silent) {
        setUpdateStatusText('检查失败：' + msg);
        showToast('检查更新失败：' + msg);
      }
    } finally {
      updateCheckInFlight = false;
    }
  }

  // ================= SUB-MANAGERS: ACCOUNTS, CATEGORIES, BUDGET, SEARCH =================
  function openBudgetModal() {
    openModal('🎯 月度总预算设置', () => `
      <div class="form-field">
        <label class="form-label"><span>每月支出预算上限 (元)</span></label>
        <input class="form-input" id="inp-monthly-bgt" type="number" min="0" step="100" value="${Number(state.budget.monthly || 0)}" />
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">
        ${[1500, 2500, 3500, 5000, 8000, 12000].map(v => `<span class="prompt-chip" data-bgt="${v}">¥${v}</span>`).join('')}
      </div>
      <button class="btn btn-primary" id="btn-save-bgt" style="width:100%;">保存预算</button>
    `, (body) => {
      body.querySelectorAll('[data-bgt]').forEach(c => {
        c.addEventListener('click', () => { body.querySelector('#inp-monthly-bgt').value = c.dataset.bgt; });
      });
      body.querySelector('#btn-save-bgt').addEventListener('click', () => {
        state.budget.monthly = Math.max(0, parseFloat(body.querySelector('#inp-monthly-bgt').value) || 0);
        saveState();
        closeModal();
        refreshActiveView();
        showToast('月度预算已保存');
      });
    });
  }

  function openAccountsModal() {
    openModal('💳 账户资产中心', () => `<div id="acc-modal-inner"></div>`, (body) => {
      renderAccountsModalInner(body);
    });
  }

  function renderAccountsModalInner(body) {
    const inner = body.querySelector('#acc-modal-inner');
    if (!inner) return;
    const totalAssets = state.accounts.filter(a => a.balance > 0).reduce((s, a) => s + Number(a.balance), 0);
    const totalDebt = state.accounts.filter(a => a.balance < 0).reduce((s, a) => s + Number(a.balance), 0);

    inner.innerHTML = `
      <div class="card" style="background:var(--primary-soft);margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;gap:6px;flex-wrap:wrap;">
          <span>总资产: <b>${fmtMoney(totalAssets)}</b></span>
          <span>负债: <b>${fmtMoney(totalDebt)}</b></span>
          <span>净资产: <b>${fmtMoney(totalAssets + totalDebt)}</b></span>
        </div>
      </div>
      <div id="acc-modal-list" style="margin-bottom:12px;">
        ${state.accounts.map(a => `
          <div class="setting-item" data-edit-acc="${escapeHtml(a.id)}" style="padding:11px 6px;">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <span style="font-size:22px;">${a.icon || '💳'}</span>
              <div style="min-width:0;">
                <div class="setting-label">${escapeHtml(a.name)}</div>
                <div class="setting-desc">点击修改名称或余额</div>
              </div>
            </div>
            <div class="acc-row-actions">
              <b style="font-size:15px;">${fmtMoney(a.balance)}</b>
              <button class="acc-del-btn" data-del-acc="${escapeHtml(a.id)}" title="删除账户">删除</button>
            </div>
          </div>
        `).join('')}
      </div>
      <div class="card" style="background:var(--bg-input);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span id="acc-form-title" style="font-size:12.5px;font-weight:700;">新增 / 修改账户</span>
          <span id="btn-new-acc" style="font-size:12px;color:var(--primary);font-weight:700;cursor:pointer;">＋ 新增账户</span>
        </div>
        <input type="hidden" id="edit-acc-id" value="" />
        <div style="display:grid;grid-template-columns:64px 1fr 1fr;gap:6px;margin-bottom:8px;">
          <input class="form-input" id="inp-acc-icon" type="text" value="💳" style="text-align:center;" />
          <input class="form-input" id="inp-acc-name" type="text" placeholder="账户名称" />
          <input class="form-input" id="inp-acc-bal" type="number" step="0.01" placeholder="当前余额" />
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-danger" id="btn-delete-acc" style="display:none;flex:1;">删除账户</button>
          <button class="btn btn-primary" id="btn-save-acc" style="flex:1.6;">保存账户</button>
        </div>
      </div>
    `;

    const idEl = inner.querySelector('#edit-acc-id');
    const iconEl = inner.querySelector('#inp-acc-icon');
    const nameEl = inner.querySelector('#inp-acc-name');
    const balEl = inner.querySelector('#inp-acc-bal');
    const titleEl = inner.querySelector('#acc-form-title');
    const saveBtn = inner.querySelector('#btn-save-acc');
    const delBtn = inner.querySelector('#btn-delete-acc');
    const newBtn = inner.querySelector('#btn-new-acc');

    function resetForm() {
      idEl.value = '';
      iconEl.value = '💳';
      nameEl.value = '';
      balEl.value = '';
      titleEl.textContent = '新增 / 修改账户';
      saveBtn.textContent = '保存账户';
      delBtn.style.display = 'none';
    }

    inner.querySelectorAll('[data-edit-acc]').forEach(row => {
      row.addEventListener('click', () => {
        const acc = state.accounts.find(a => a.id === row.dataset.editAcc);
        if (!acc) return;
        idEl.value = acc.id;
        iconEl.value = acc.icon || '💳';
        nameEl.value = acc.name;
        balEl.value = acc.balance;
        titleEl.textContent = '正在编辑：' + acc.name;
        saveBtn.textContent = '更新「' + acc.name + '」';
        delBtn.style.display = '';
        inner.scrollTop = inner.scrollHeight;
      });
    });

    inner.querySelectorAll('[data-del-acc]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDeleteAccountConfirm(btn.dataset.delAcc);
      });
    });

    newBtn.addEventListener('click', resetForm);

    delBtn.addEventListener('click', () => {
      if (idEl.value) openDeleteAccountConfirm(idEl.value);
    });

    saveBtn.addEventListener('click', () => {
      const id = idEl.value;
      const icon = iconEl.value.trim() || '💳';
      const name = nameEl.value.trim();
      const bal = parseFloat(balEl.value || '0') || 0;
      if (!name) { showToast('请输入账户名称'); return; }
      if (id) {
        const acc = state.accounts.find(a => a.id === id);
        if (acc) {
          acc.icon = icon;
          acc.name = name;
          acc.balance = Number(bal.toFixed(2));
        }
      } else {
        state.accounts.push({
          id: 'acc_' + Date.now(),
          name,
          icon,
          type: 'custom',
          color: getThemePreset().primary,
          balance: Number(bal.toFixed(2))
        });
      }
      saveState();
      refreshActiveView();
      showToast('账户已保存');
      renderAccountsModalInner(body);
    });
  }

  function openDeleteAccountConfirm(accountId) {
    const acc = state.accounts.find(a => a.id === accountId);
    if (!acc) return;
    if (state.accounts.length <= 1) {
      showToast('至少需要保留一个账户噢');
      return;
    }
    const linkedCount = state.transactions.filter(t => t.accountId === accountId || t.toAccountId === accountId).length;
    openModal('确认删除账户？', () => `
      <p style="color:var(--text-sec);margin-bottom:14px;line-height:1.65;">
        确定要删除账户「<b>${escapeHtml(acc.name)}</b>」吗？
        ${linkedCount > 0 ? `该账户关联了 <b>${linkedCount}</b> 笔历史账单，删除后账单仍会保留，并显示为「已删除账户」。` : '删除后该账户将从账户列表中移除。'}
      </p>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-outline" id="acc-del-cancel" style="flex:1;">取消</button>
        <button class="btn btn-danger" id="acc-del-confirm" style="flex:1;">确认删除</button>
      </div>
    `, (b) => {
      b.querySelector('#acc-del-cancel').addEventListener('click', openAccountsModal);
      b.querySelector('#acc-del-confirm').addEventListener('click', () => {
        state.accounts = state.accounts.filter(a => a.id !== accountId);
        saveState();
        haptic(12);
        refreshActiveView();
        showToast(`已删除账户「${acc.name}」`);
        openAccountsModal();
      });
    });
  }

  function openCategoryManagerModal(defaultType) {
    let cType = defaultType || 'expense';
    openModal('🏷️ 收支分类管理', () => `
      <div class="seg-control" id="cm-seg" style="margin-bottom:10px;">
        <button class="seg-btn ${cType === 'expense' ? 'active' : ''}" data-ct="expense">支出分类</button>
        <button class="seg-btn ${cType === 'income' ? 'active' : ''}" data-ct="income">收入分类</button>
      </div>
      <div class="card" style="background:var(--bg-input);margin-bottom:12px;">
        <div style="font-size:12.5px;font-weight:700;margin-bottom:6px;">新增自定义分类</div>
        <div style="display:grid;grid-template-columns:56px 1fr 72px;gap:6px;">
          <input class="form-input" id="cm-icon" type="text" value="🌟" style="text-align:center;" />
          <input class="form-input" id="cm-name" type="text" placeholder="分类名称（如：谷子、宠物）" />
          <button class="btn btn-primary" id="cm-add">添加</button>
        </div>
      </div>
      <div id="cm-list" style="max-height:46vh;overflow-y:auto;"></div>
    `, (body) => {
      function drawList() {
        const list = state.categories.filter(c => c.type === cType);
        body.querySelector('#cm-list').innerHTML = list.map(c => `
          <div class="setting-item" style="padding:8px 6px;">
            <div style="display:flex;align-items:center;gap:9px;">
              <span class="cat-badge" style="width:32px;height:32px;font-size:16px;background:${hexAlpha(c.color, 0.16)};">${c.icon}</span>
              <span><b>${escapeHtml(c.name)}</b> <small style="color:var(--text-muted);">${escapeHtml(c.group || '')}</small></span>
            </div>
            ${c.id.startsWith('custom.') ? `<button class="btn btn-danger" data-del-cat="${escapeHtml(c.id)}" style="padding:4px 10px;font-size:11px;">删除</button>` : ''}
          </div>
        `).join('');
        body.querySelectorAll('[data-del-cat]').forEach(b => {
          b.addEventListener('click', () => {
            state.categories = state.categories.filter(x => x.id !== b.dataset.delCat);
            saveState();
            drawList();
          });
        });
      }
      drawList();
      body.querySelectorAll('#cm-seg .seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          cType = btn.dataset.ct;
          body.querySelectorAll('#cm-seg .seg-btn').forEach(x => x.classList.toggle('active', x === btn));
          drawList();
        });
      });
      body.querySelector('#cm-add').addEventListener('click', () => {
        const icon = body.querySelector('#cm-icon').value.trim() || '🌟';
        const name = body.querySelector('#cm-name').value.trim();
        if (!name) { showToast('请输入分类名称'); return; }
        state.categories.unshift({
          id: 'custom.' + Date.now(),
          group: '自定义',
          name,
          type: cType,
          icon,
          color: cType === 'income' ? '#109173' : getThemePreset().primary,
          fav: true
        });
        body.querySelector('#cm-name').value = '';
        saveState();
        drawList();
        showToast('已添加新分类');
      });
    });
  }

  function openSearchModal() {
    openModal('🔍 搜索与筛选账单', () => `
      <div style="display:flex;gap:6px;margin-bottom:10px;">
        <input class="form-input" id="srch-kw" type="text" placeholder="输入备注、分类、账户名或金额..." />
      </div>
      <div id="srch-results"></div>
    `, (body) => {
      const inp = body.querySelector('#srch-kw');
      const resBox = body.querySelector('#srch-results');
      function run() {
        const kw = inp.value.trim().toLowerCase();
        const hits = state.transactions.filter(t => {
          if (!kw) return true;
          const cat = state.categories.find(c => c.id === t.categoryId);
          const acc = state.accounts.find(a => a.id === t.accountId);
          const hay = `${t.note || ''} ${cat ? cat.name : ''} ${cat ? cat.group : ''} ${acc ? acc.name : ''} ${t.amount} ${t.date}`.toLowerCase();
          return hay.includes(kw);
        });
        renderTransactionGroups(resBox, hits.slice(0, 80));
      }
      inp.addEventListener('input', run);
      run();
      setTimeout(() => inp.focus(), 80);
    });
  }

  function downloadOrExportFile(filename, mimeType, content) {
    if (window.AndroidBridge && window.AndroidBridge.exportFile) {
      window.AndroidBridge.exportFile(filename, mimeType, content);
      return;
    }
    const blob = new Blob([content], { type: mimeType + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('文件已触发下载');
  }

  function refreshActiveView() {
    if (activeTab === 'home') renderHome();
    else if (activeTab === 'insights') renderInsights();
    else if (activeTab === 'chat') renderChat();
    else if (activeTab === 'settings') renderSettings();
  }

  // ================= EVENT BINDINGS =================
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        haptic(8);
        switchTab(btn.dataset.tab);
      });
    });
    document.getElementById('btn-fab-add').addEventListener('click', () => openTransactionModal(null));
    document.getElementById('modal-close').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // Home actions
    document.getElementById('btn-toggle-privacy').addEventListener('click', () => {
      state.theme.hideAmounts = !state.theme.hideAmounts;
      saveState();
      refreshActiveView();
    });
    document.getElementById('btn-open-search').addEventListener('click', openSearchModal);
    document.getElementById('btn-open-accounts').addEventListener('click', openAccountsModal);
    document.getElementById('home-net-worth').addEventListener('click', openAccountsModal);
    document.getElementById('btn-home-prev-month').addEventListener('click', () => { homeMonthOffset--; renderHome(); });
    document.getElementById('btn-home-next-month').addEventListener('click', () => { homeMonthOffset++; renderHome(); });
    document.getElementById('home-tip-banner').addEventListener('click', () => switchTab('chat'));
    document.getElementById('home-companion-entry').addEventListener('click', () => {
      openModal(`${state.companion.name || '沃玛'} · 角色立绘预览`, () => `
        <div style="text-align:center;">
          <img src="${escapeHtml(state.companion.customAvatar || 'assets/ai_avatar_full.jpg')}" style="max-width:100%;border-radius:18px;box-shadow:var(--shadow-md);" />
          <div style="margin-top:12px;display:flex;gap:8px;justify-content:center;">
            <button class="btn btn-primary" id="btn-jump-chat">去和${escapeHtml(state.companion.name || '沃玛')}聊天记账</button>
          </div>
        </div>
      `, (body) => {
        body.querySelector('#btn-jump-chat').addEventListener('click', () => {
          closeModal();
          switchTab('chat');
        });
      });
    });
    document.getElementById('card-budget').addEventListener('click', openBudgetModal);
    document.getElementById('card-spend-curve').addEventListener('click', () => {
      insState.view = 'charts';
      switchTab('insights');
    });
    document.getElementById('btn-home-manage-accounts').addEventListener('click', openAccountsModal);
    document.querySelectorAll('#home-partition-tabs .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        homePartitionType = btn.dataset.ptype;
        const { ym } = getTargetYearMonth(homeMonthOffset);
        const monthTxs = state.transactions.filter(t => (t.date || '').startsWith(ym));
        renderHomePartition(monthTxs);
      });
    });
    document.getElementById('btn-quick-transfer').addEventListener('click', () => {
      openNewTransferModal();
    });

    // Insights controls
    document.querySelectorAll('#ins-mode-tabs .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        insState.view = btn.dataset.mode;
        insState.selectedSlice = null;
        insState.selectedTrendIdx = null;
        if (insState.view === 'list') {
          insState.type = 'all';
        } else if (insState.type === 'all') {
          insState.type = 'expense';
        }
        renderInsights();
      });
    });
    document.querySelectorAll('#ins-period-tabs .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        insState.period = btn.dataset.period;
        insState.offset = 0;
        insState.selectedSlice = null;
        insState.selectedTrendIdx = null;
        document.querySelectorAll('#ins-period-tabs .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderInsights();
      });
    });
    document.querySelectorAll('#ins-type-tabs .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        insState.type = btn.dataset.type;
        insState.selectedSlice = null;
        document.querySelectorAll('#ins-type-tabs .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderInsights();
      });
    });
    const insListSearch = document.getElementById('ins-list-search');
    if (insListSearch) {
      insListSearch.addEventListener('input', (e) => {
        insState.listQuery = e.target.value;
        renderInsights();
      });
    }
    document.getElementById('btn-ins-prev').addEventListener('click', () => { insState.offset--; insState.selectedTrendIdx = null; renderInsights(); });
    document.getElementById('btn-ins-next').addEventListener('click', () => { insState.offset++; insState.selectedTrendIdx = null; renderInsights(); });
    document.querySelectorAll('#ins-chart-mode .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        insState.chartMode = btn.dataset.mode;
        document.querySelectorAll('#ins-chart-mode .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderInsights();
      });
    });

    const donutCanvas = document.getElementById('canvas-cat-donut');
    donutCanvas.addEventListener('click', (e) => {
      const idx = CHARTS.hitTestCategoryDonut(donutCanvas, e.clientX, e.clientY);
      if (idx == null) return;
      insState.selectedSlice = (idx < 0 || insState.selectedSlice === idx) ? null : idx;
      renderInsights();
    });

    const trendCanvas = document.getElementById('canvas-trend');
    const onTrendPoint = (clientX) => {
      const idx = CHARTS.hitTestTrendIndex(trendCanvas, clientX);
      if (idx != null && idx !== insState.selectedTrendIdx) {
        insState.selectedTrendIdx = idx;
        const td = trendCanvas.__trendData;
        if (td) {
          const isDark = state.theme.darkMode;
          CHARTS.drawTrendChart(trendCanvas, td.labels, td.expSeries, td.incSeries, insState.chartMode, idx, {
            primary: getThemePreset().primary,
            textColor: isDark ? '#F6EFEF' : '#2B211F',
            secColor: isDark ? '#B7AAAC' : '#7A6A66',
            gridColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(140,130,130,0.14)',
            tooltipText: isDark ? '#151316' : '#FFFFFF'
          });
        }
      }
    };
    trendCanvas.addEventListener('pointerdown', (e) => onTrendPoint(e.clientX));
    trendCanvas.addEventListener('pointermove', (e) => { if (e.buttons) onTrendPoint(e.clientX); });

    // Chat events
    document.getElementById('btn-chat-send').addEventListener('click', () => handleSendChat());
    const chatInput = document.getElementById('chat-input');
    chatInput.addEventListener('input', () => {
      chatInput.style.height = '40px';
      chatInput.style.height = Math.min(96, chatInput.scrollHeight) + 'px';
    });
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendChat();
      }
    });
    document.querySelectorAll('#chat-quick-prompts .prompt-chip').forEach(chip => {
      chip.addEventListener('click', () => handleSendChat(chip.dataset.prompt));
    });
    document.getElementById('chat-model-badge').addEventListener('click', () => switchTab('settings'));
    document.getElementById('btn-chat-config').addEventListener('click', () => switchTab('settings'));
    document.getElementById('btn-chat-clear').addEventListener('click', () => {
      state.chatMessages = createDefaultState().chatMessages;
      saveState();
      renderChat();
      showToast('已开启新对话');
    });

    // Settings events
    document.getElementById('cfg-provider').addEventListener('change', (e) => {
      const p = DATA.LLM_PROVIDER_PRESETS.find(x => x.id === e.target.value);
      if (!p) return;
      state.ai.provider = p.id;
      if (p.baseUrl) document.getElementById('cfg-base-url').value = p.baseUrl;
      if (p.defaultModel) {
        document.getElementById('cfg-model').value = p.defaultModel;
        state.ai.model = p.defaultModel;
      }
      if (p.models && p.models.length) {
        state.ai.discoveredModels = p.models.slice();
        renderModelChips();
      }
    });

    document.getElementById('btn-toggle-key').addEventListener('click', () => {
      const inp = document.getElementById('cfg-api-key');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('btn-fetch-models').addEventListener('click', async () => {
      readLlmFormIntoState();
      const resBox = document.getElementById('cfg-test-result');
      resBox.style.display = 'block';
      resBox.textContent = '⏳ 正在向接口请求可用模型列表...';
      try {
        const models = await LLM.discoverModels(state.ai);
        if (!models.length) throw new Error('接口未返回模型条目，可手动输入模型名称');
        state.ai.discoveredModels = models;
        if (!state.ai.model) {
          state.ai.model = models[0];
          document.getElementById('cfg-model').value = models[0];
        }
        saveState();
        renderModelChips();
        resBox.textContent = `✅ 成功拉取 ${models.length} 个模型！点击上方标签即可快速选用。`;
      } catch (err) {
        resBox.textContent = '❌ ' + err.message;
      }
    });

    document.getElementById('btn-test-llm').addEventListener('click', async () => {
      readLlmFormIntoState();
      const resBox = document.getElementById('cfg-test-result');
      resBox.style.display = 'block';
      resBox.textContent = '⚡ 正在发送握手测试请求...';
      try {
        const out = await LLM.testConnection(state.ai);
        saveState();
        renderSettings();
        resBox.textContent = `✅ 连接成功 (${out.latencyMs} ms) · 模型回复: ${out.preview}`;
      } catch (err) {
        resBox.textContent = '❌ 连接失败: ' + err.message;
      }
    });

    document.getElementById('btn-save-llm').addEventListener('click', () => {
      readLlmFormIntoState();
      saveState();
      renderSettings();
      showToast('大模型配置已保存 ✅');
    });

    ['sw-stream', 'sw-context', 'sw-auto-book', 'sw-auto-comment'].forEach(id => {
      document.getElementById(id).addEventListener('change', (e) => {
        if (id === 'sw-stream') state.ai.stream = e.target.checked;
        if (id === 'sw-context') state.ai.injectLedgerContext = e.target.checked;
        if (id === 'sw-auto-book') state.ai.autoBookFromChat = e.target.checked;
        if (id === 'sw-auto-comment') state.ai.autoAiComment = e.target.checked;
        saveState();
      });
    });

    document.getElementById('sw-dark-mode').addEventListener('change', (e) => {
      state.theme.darkMode = e.target.checked;
      applyTheme();
      saveState();
    });

    document.getElementById('input-avatar-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        // Resize to 320x320 dataURL so localStorage stays lightweight
        const img = new Image();
        img.onload = () => {
          const cv = document.createElement('canvas');
          const s = Math.min(img.width, img.height);
          cv.width = 320;
          cv.height = 320;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 320, 320);
          state.companion.customAvatar = cv.toDataURL('image/jpeg', 0.88);
          saveState();
          syncAvatars();
          showToast('AI 头像已更新');
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('btn-reset-avatar').addEventListener('click', () => {
      state.companion.customAvatar = '';
      saveState();
      syncAvatars();
      showToast('已恢复图二默认头像');
    });

    document.getElementById('btn-reset-persona').addEventListener('click', () => {
      state.companion.name = '沃玛';
      state.companion.userNickname = '小伙伴';
      state.companion.systemPrompt = DATA.DEFAULT_WARMA_PROMPT;
      saveState();
      renderSettings();
      showToast('已恢复默认沃玛人设');
    });

    document.getElementById('btn-save-persona').addEventListener('click', () => {
      state.companion.name = document.getElementById('cfg-ai-name').value.trim() || '沃玛';
      state.companion.userNickname = document.getElementById('cfg-user-nick').value.trim() || '小伙伴';
      state.companion.systemPrompt = document.getElementById('cfg-system-prompt').value.trim() || DATA.DEFAULT_WARMA_PROMPT;
      saveState();
      syncAvatars();
      showToast('角色与提示词设定已保存 ✨');
    });

    document.getElementById('set-manage-accounts').addEventListener('click', openAccountsModal);
    document.getElementById('set-manage-categories').addEventListener('click', () => openCategoryManagerModal('expense'));
    document.getElementById('set-manage-budget').addEventListener('click', openBudgetModal);

    document.getElementById('btn-export-json').addEventListener('click', () => {
      const fname = `沃玛记账备份_${DATA.fmtDate(new Date())}.json`;
      downloadOrExportFile(fname, 'application/json', JSON.stringify(state, null, 2));
    });

    document.getElementById('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          if (!Array.isArray(imported.transactions)) throw new Error('无效的备份文件结构');
          localStorage.setItem(STORAGE_KEY, JSON.stringify(imported));
          state = loadState();
          applyTheme();
          renderSettings();
          showToast('备份数据已成功恢复 🎉');
        } catch (err) {
          showToast('导入失败: ' + err.message);
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('btn-export-csv').addEventListener('click', () => {
      const header = '\uFEFF日期,时间,类型,分类,账户,金额,备注,AI点评\n';
      const rows = state.transactions.map(t => {
        const cat = state.categories.find(c => c.id === t.categoryId);
        const acc = state.accounts.find(a => a.id === t.accountId);
        const typeLbl = t.type === 'income' ? '收入' : (t.type === 'transfer' ? '转账' : '支出');
        const esc = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';
        return [t.date, t.time || '', typeLbl, cat ? cat.name : '转账', acc ? acc.name : '', t.amount, esc(t.note), esc(t.aiComment)].join(',');
      }).join('\n');
      downloadOrExportFile(`沃玛记账明细_${DATA.fmtDate(new Date())}.csv`, 'text/csv', header + rows);
    });

    document.getElementById('btn-clear-demo').addEventListener('click', () => {
      openModal('确认清空全部账单？', () => `
        <p style="color:var(--text-sec);margin-bottom:14px;">此操作将清空所有收支账单明细（你的大模型 API 配置、人设与账户列表会保留）。确定要清空吗？</p>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline" id="c-cancel" style="flex:1;">取消</button>
          <button class="btn btn-danger" id="c-confirm" style="flex:1;">确认清空</button>
        </div>
      `, (body) => {
        body.querySelector('#c-cancel').addEventListener('click', closeModal);
        body.querySelector('#c-confirm').addEventListener('click', () => {
          state.transactions = [];
          saveState();
          closeModal();
          refreshActiveView();
          showToast('账单已清空');
        });
      });
    });

    // GitHub update settings
    const autoUpdateSw = document.getElementById('sw-auto-update');
    if (autoUpdateSw) {
      autoUpdateSw.addEventListener('change', (e) => {
        state.update = state.update || { autoCheck: true, lastCheckTs: 0, skippedVersion: '' };
        state.update.autoCheck = e.target.checked;
        saveState();
      });
    }
    const checkUpdateBtn = document.getElementById('btn-check-update');
    if (checkUpdateBtn) {
      checkUpdateBtn.addEventListener('click', () => {
        haptic(10);
        checkGithubUpdate(false);
      });
    }
    const openRepoBtn = document.getElementById('btn-open-repo');
    if (openRepoBtn) {
      openRepoBtn.addEventListener('click', () => openExternalUrl(GITHUB_REPO_URL));
    }

    window.addEventListener('resize', () => {
      if (activeTab === 'home') renderHome();
      if (activeTab === 'insights') renderInsights();
    });
  }

  function openNewTransferModal() {
    openTransactionModal(null);
    const transferBtn = document.querySelector('#tx-type-seg [data-t="transfer"]');
    if (transferBtn) transferBtn.click();
  }

  // Boot
  applyTheme();
  bindEvents();
  renderHome();
  if (state.update && state.update.autoCheck !== false) {
    setTimeout(() => { checkGithubUpdate(true); }, 1500);
  }
})();
