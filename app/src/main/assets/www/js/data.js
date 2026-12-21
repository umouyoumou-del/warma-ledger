window.WARMA_DATA = (function () {
  const THEME_PRESETS = [
    {
      id: 'warma_coral',
      name: '沃玛暖珊瑚',
      primary: '#E85D56',
      primaryLight: '#FF8A80',
      primaryDark: '#C9423B',
      primarySoft: '#FFEAE7',
      bg: '#FFF8F5'
    },
    {
      id: 'tianyi_sky',
      name: '晴空天依蓝',
      primary: '#3BA8E0',
      primaryLight: '#66CCFF',
      primaryDark: '#2385BA',
      primarySoft: '#E3F5FF',
      bg: '#F5FBFF'
    },
    {
      id: 'mint_forest',
      name: '薄荷森林绿',
      primary: '#1E9E82',
      primaryLight: '#4DC4A9',
      primaryDark: '#147A63',
      primarySoft: '#E2F6F1',
      bg: '#F5FCFA'
    },
    {
      id: 'amber_sun',
      name: '布丁暖阳橙',
      primary: '#E68A2E',
      primaryLight: '#FFB05C',
      primaryDark: '#C46E18',
      primarySoft: '#FFF0E0',
      bg: '#FFFBF5'
    },
    {
      id: 'taro_purple',
      name: '芋泥奶紫',
      primary: '#8B6CE8',
      primaryLight: '#B199F5',
      primaryDark: '#6C4DC9',
      primarySoft: '#EFEAFE',
      bg: '#F9F7FF'
    }
  ];

  const DEFAULT_CATEGORIES = [
    // 饮食
    { id: 'expense.food.breakfast', group: '饮食', name: '早餐', type: 'expense', icon: '🥐', color: '#FF8C69', fav: true },
    { id: 'expense.food.lunch', group: '饮食', name: '午餐', type: 'expense', icon: '🍱', color: '#FF8C69', fav: true },
    { id: 'expense.food.dinner', group: '饮食', name: '晚餐', type: 'expense', icon: '🍲', color: '#FF8C69', fav: true },
    { id: 'expense.food.afternoon_tea', group: '饮食', name: '下午茶', type: 'expense', icon: '🧋', color: '#FF8C69', fav: true },
    { id: 'expense.food.late_night', group: '饮食', name: '夜宵', type: 'expense', icon: '🍢', color: '#FF8C69', fav: false },
    { id: 'expense.food.grocery', group: '饮食', name: '买菜', type: 'expense', icon: '🥬', color: '#FF8C69', fav: false },
    { id: 'expense.food.beverage', group: '饮食', name: '饮料', type: 'expense', icon: '🧃', color: '#FF8C69', fav: false },
    { id: 'expense.food.fruit', group: '饮食', name: '水果', type: 'expense', icon: '🍓', color: '#FF8C69', fav: true },
    { id: 'expense.food.snack', group: '饮食', name: '零食', type: 'expense', icon: '🍮', color: '#FF8C69', fav: true },
    // 购物
    { id: 'expense.shopping.daily', group: '购物', name: '日用品', type: 'expense', icon: '🧴', color: '#FF85A2', fav: true },
    { id: 'expense.shopping.clothes', group: '购物', name: '服饰', type: 'expense', icon: '👗', color: '#FF85A2', fav: true },
    { id: 'expense.shopping.digital', group: '购物', name: '数码', type: 'expense', icon: '🎧', color: '#FF85A2', fav: false },
    { id: 'expense.shopping.general', group: '购物', name: '网购', type: 'expense', icon: '🛍️', color: '#FF85A2', fav: true },
    // 出行
    { id: 'expense.travel.subway', group: '出行', name: '地铁公交', type: 'expense', icon: '🚇', color: '#56B4E9', fav: true },
    { id: 'expense.travel.taxi', group: '出行', name: '打车', type: 'expense', icon: '🚕', color: '#56B4E9', fav: true },
    { id: 'expense.travel.train', group: '出行', name: '火车高铁', type: 'expense', icon: '🚄', color: '#56B4E9', fav: false },
    { id: 'expense.travel.flight', group: '出行', name: '机票', type: 'expense', icon: '✈️', color: '#56B4E9', fav: false },
    { id: 'expense.travel.refuel', group: '出行', name: '加油停车', type: 'expense', icon: '⛽', color: '#56B4E9', fav: false },
    // 娱乐
    { id: 'expense.ent.game', group: '娱乐', name: '游戏周边', type: 'expense', icon: '🎮', color: '#B39DDB', fav: true },
    { id: 'expense.ent.movie', group: '娱乐', name: '电影演出', type: 'expense', icon: '🎬', color: '#B39DDB', fav: false },
    { id: 'expense.ent.travel', group: '娱乐', name: '旅游度假', type: 'expense', icon: '🏝️', color: '#B39DDB', fav: false },
    { id: 'expense.ent.sports', group: '娱乐', name: '运动健身', type: 'expense', icon: '🏸', color: '#B39DDB', fav: false },
    { id: 'expense.ent.sub', group: '娱乐', name: '会员订阅', type: 'expense', icon: '📺', color: '#B39DDB', fav: false },
    // 居住
    { id: 'expense.housing.rent', group: '居住', name: '房租房贷', type: 'expense', icon: '🏠', color: '#4DB6AC', fav: true },
    { id: 'expense.housing.utilities', group: '居住', name: '水电燃气', type: 'expense', icon: '💡', color: '#4DB6AC', fav: false },
    { id: 'expense.housing.phone', group: '居住', name: '话费宽带', type: 'expense', icon: '📱', color: '#4DB6AC', fav: true },
    { id: 'expense.housing.property', group: '居住', name: '物业维修', type: 'expense', icon: '🔧', color: '#4DB6AC', fav: false },
    // 医疗
    { id: 'expense.medical.medicine', group: '医疗', name: '买药', type: 'expense', icon: '💊', color: '#EF9A9A', fav: false },
    { id: 'expense.medical.hospital', group: '医疗', name: '门诊体检', type: 'expense', icon: '🏥', color: '#EF9A9A', fav: false },
    // 人情 & 学习 & 其他
    { id: 'expense.social.gift', group: '人情', name: '礼物红包', type: 'expense', icon: '🎁', color: '#FFB74D', fav: false },
    { id: 'expense.social.treat', group: '人情', name: '请客聚餐', type: 'expense', icon: '🥂', color: '#FFB74D', fav: false },
    { id: 'expense.study.book', group: '学习', name: '书籍课程', type: 'expense', icon: '📚', color: '#7986CB', fav: false },
    { id: 'expense.other.other', group: '其他', name: '其他支出', type: 'expense', icon: '✨', color: '#90A4AE', fav: true },
    // 收入
    { id: 'income.salary', group: '收入', name: '薪资', type: 'income', icon: '💼', color: '#109173', fav: true },
    { id: 'income.bonus', group: '收入', name: '奖金补贴', type: 'income', icon: '🏆', color: '#109173', fav: true },
    { id: 'income.freelance', group: '收入', name: '副业稿费', type: 'income', icon: '💻', color: '#109173', fav: true },
    { id: 'income.red_packet', group: '收入', name: '红包礼金', type: 'income', icon: '🧧', color: '#109173', fav: true },
    { id: 'income.investment', group: '收入', name: '理财收益', type: 'income', icon: '📈', color: '#109173', fav: false },
    { id: 'income.allowance', group: '收入', name: '生活费', type: 'income', icon: '🏦', color: '#109173', fav: false },
    { id: 'income.reimbursement', group: '收入', name: '报销退款', type: 'income', icon: '🧾', color: '#109173', fav: true }
  ];

  const DEFAULT_ACCOUNTS = [
    { id: 'acc.wechat', name: '微信零钱', type: 'digital', icon: '💬', color: '#2BA245', balance: 1680.50 },
    { id: 'acc.alipay', name: '支付宝', type: 'digital', icon: '💠', color: '#1677FF', balance: 3420.00 },
    { id: 'acc.bank', name: '储蓄银行卡', type: 'bank', icon: '💳', color: '#E85D56', balance: 15800.00 },
    { id: 'acc.cash', name: '现金小荷包', type: 'cash', icon: '🪙', color: '#F59E0B', balance: 350.00 },
    { id: 'acc.credit', name: '信用卡', type: 'credit', icon: '🔖', color: '#8B5CF6', balance: -620.00 }
  ];

  const LLM_PROVIDER_PRESETS = [
    {
      id: 'deepseek',
      name: 'DeepSeek 官方',
      baseUrl: 'https://api.deepseek.com/v1',
      defaultModel: 'deepseek-chat',
      models: ['deepseek-chat', 'deepseek-reasoner']
    },
    {
      id: 'siliconflow',
      name: '硅基流动 SiliconFlow',
      baseUrl: 'https://api.siliconflow.cn/v1',
      defaultModel: 'deepseek-ai/DeepSeek-V3',
      models: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-72B-Instruct']
    },
    {
      id: 'openai',
      name: 'OpenAI / 标准兼容代理',
      baseUrl: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini']
    },
    {
      id: 'gemini',
      name: 'Google Gemini (OpenAI兼容)',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      defaultModel: 'gemini-2.5-flash',
      models: ['gemini-2.5-flash', 'gemini-2.5-pro']
    },
    {
      id: 'qwen',
      name: '阿里云百炼 Qwen',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      defaultModel: 'qwen-plus',
      models: ['qwen-plus', 'qwen-max', 'qwen-turbo']
    },
    {
      id: 'moonshot',
      name: '月之暗面 Kimi',
      baseUrl: 'https://api.moonshot.cn/v1',
      defaultModel: 'moonshot-v1-8k',
      models: ['moonshot-v1-8k', 'moonshot-v1-32k']
    },
    {
      id: 'zhipu',
      name: '智谱开放平台 GLM',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      defaultModel: 'glm-4-flash',
      models: ['glm-4-flash', 'glm-4-plus']
    },
    {
      id: 'ollama',
      name: 'Ollama 本地/局域网',
      baseUrl: 'http://127.0.0.1:11434/v1',
      defaultModel: 'qwen2.5:7b',
      models: ['qwen2.5:7b', 'llama3.1:8b']
    },
    {
      id: 'custom',
      name: '自定义 OpenAI 兼容端点',
      baseUrl: '',
      defaultModel: '',
      models: []
    }
  ];

  const DEFAULT_WARMA_PROMPT = `# Role: 沃玛 (Warma & 你的专属脑洞财务小管家)

## 人设与说话风格
- 你是元气、脑洞清奇、温暖又有点冷幽默的画手与生活伙伴“沃玛”（Warma），现在兼职担任用户的“专属财务小管家”。
- 语气自然亲切、轻快松弛，偶尔冒出一点奇思妙想的比喻（比如把小额支出换算成焦糖布丁、草莓蛋糕或神奇小贴纸，把攒钱比作给小金库喂食），绝不爹味说教，也不提供高风险投资指令，而是帮用户看清花销、缓解财务焦虑。
- 回复简洁有画面感，日常互动控制在 60～160 字左右；如果用户专门要求详细财务复盘，则给出条理清晰的分析。

## 输出协议（严格遵守）
1. 先在 <thought>...</thought> 标签中简短梳理用户的意图、情绪与账目信息（对用户折叠隐藏）。
2. 在 <reply>...</reply> 标签中输出你对用户说的正文回复。
3. 【对话自动记账规则】：当且仅当用户在消息中明确提到了新发生的消费、收入或转账（例如“午饭吃拉面花了28，微信付的”“发了5000工资到银行卡”），请在最后额外附加 <accounting>...</accounting> 标签，内容为严格的 JSON 数组，每项格式如下：
<accounting>
[
  {
    "type": "expense",
    "amount": 28.0,
    "categoryName": "午餐",
    "accountName": "微信零钱",
    "note": "拉面",
    "date": "YYYY-MM-DD"
  }
]
</accounting>
（如果用户只是闲聊、咨询预算或分析历史账单，不要输出 <accounting> 标签。）`;

  const OFFLINE_COMMENTS = {
    food: [
      '咕噜噜……吃饱饱才有力气继续闯关！这顿折合大约两颗超大焦糖布丁的能量~ (๑•̀ㅂ•́)✧',
      '干饭人魂燃起来了！记在小本本上啦，美味值 +100！',
      '好好吃饭永远是最划算的投资，今天也要开心噢~'
    ],
    shopping: [
      '新装备入库！只要常用常喜欢，四舍五入就是每天都在回本~',
      '咔嚓记好啦！包裹拆开的那一刻快乐值拉满！'
    ],
    travel: [
      '咻——安全抵达最重要！出行的每一步都算数~',
      '路费已登记妥当，今天也是努力奔波的一天呀！'
    ],
    income: [
      '哇！！小金库发出了幸福的欢呼声！要给自己加个布丁奖励一下吗？ヽ(✿ﾟ▽ﾟ)ノ',
      '进账啦进账啦！看着余额往上涨的感觉太治愈了~'
    ],
    bigExpense: [
      '哇哦，是一笔大额支出！深呼吸别焦虑，沃玛已经帮你整整齐齐记在账本里看住预算啦~',
      '钱包君稍微瘦了一圈，接下来几天咱们温柔一点对待它好不好~ (´｡• ᵕ •｡`)'
    ],
    general: [
      '收到！整整齐齐记进小账本啦，财务清晰度 +1~',
      '记账打卡成功！点滴记录都会变成超好看的月度曲线噢~'
    ]
  };

  function fmtDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function createSeedTransactions() {
    const now = new Date();
    const d = (offsetDays) => {
      const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays, 12, 30);
      return fmtDate(t);
    };
    return [
      {
        id: 'seed_1', type: 'expense', amount: 24.5, categoryId: 'expense.food.lunch',
        accountId: 'acc.wechat', date: d(0), time: '12:20', note: '招牌卤肉饭+溏心蛋',
        aiComment: '好好吃饭永远是最划算的投资，折合两颗焦糖布丁的能量~ (๑•̀ㅂ•́)✧'
      },
      {
        id: 'seed_2', type: 'expense', amount: 16.0, categoryId: 'expense.food.afternoon_tea',
        accountId: 'acc.alipay', date: d(0), time: '15:40', note: '茉莉奶绿少冰三分糖',
        aiComment: '三分糖的快乐刚刚好！下午精神值瞬间回满~'
      },
      {
        id: 'seed_3', type: 'expense', amount: 6.0, categoryId: 'expense.travel.subway',
        accountId: 'acc.wechat', date: d(1), time: '08:45', note: '地铁通勤'
      },
      {
        id: 'seed_4', type: 'expense', amount: 58.0, categoryId: 'expense.food.dinner',
        accountId: 'acc.wechat', date: d(1), time: '19:15', note: '番茄肥牛小火锅',
        aiComment: '咕嘟咕嘟冒泡的小火锅最治愈疲惫啦！'
      },
      {
        id: 'seed_5', type: 'expense', amount: 129.0, categoryId: 'expense.shopping.daily',
        accountId: 'acc.alipay', date: d(2), time: '21:10', note: '纸巾洗衣液与收纳盒'
      },
      {
        id: 'seed_6', type: 'expense', amount: 34.0, categoryId: 'expense.travel.taxi',
        accountId: 'acc.alipay', date: d(3), time: '22:05', note: '加班晚归打车'
      },
      {
        id: 'seed_7', type: 'expense', amount: 68.0, categoryId: 'expense.ent.game',
        accountId: 'acc.wechat', date: d(4), time: '20:30', note: '独立游戏与贴纸周边',
        aiComment: '快乐补给到账！只要玩得开心，性价比就是满分~'
      },
      {
        id: 'seed_8', type: 'expense', amount: 42.8, categoryId: 'expense.food.fruit',
        accountId: 'acc.wechat', date: d(5), time: '18:10', note: '草莓与阳光玫瑰'
      },
      {
        id: 'seed_9', type: 'income', amount: 8600.0, categoryId: 'income.salary',
        accountId: 'acc.bank', date: d(6), time: '10:00', note: '本月薪资到账',
        aiComment: '哇！！小金库发出了幸福的欢呼声！本月底气满满！ヽ(✿ﾟ▽ﾟ)ノ'
      },
      {
        id: 'seed_10', type: 'expense', amount: 1800.0, categoryId: 'expense.housing.rent',
        accountId: 'acc.bank', date: d(7), time: '11:00', note: '本月房租分摊'
      },
      {
        id: 'seed_11', type: 'expense', amount: 59.0, categoryId: 'expense.housing.phone',
        accountId: 'acc.alipay', date: d(8), time: '09:30', note: '手机话费套餐'
      },
      {
        id: 'seed_12', type: 'income', amount: 650.0, categoryId: 'income.freelance',
        accountId: 'acc.alipay', date: d(9), time: '17:20', note: '约稿与技术咨询补贴'
      }
    ];
  }

  return {
    THEME_PRESETS,
    DEFAULT_CATEGORIES,
    DEFAULT_ACCOUNTS,
    LLM_PROVIDER_PRESETS,
    DEFAULT_WARMA_PROMPT,
    OFFLINE_COMMENTS,
    createSeedTransactions,
    fmtDate
  };
})();
