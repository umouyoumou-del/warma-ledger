# 沃玛记账 (Warma Ledger)

一款轻量、可爱的本地记账 Android 应用：支出/收入/转账记账、多维度图表分析、渠道收支概览、AI 陪伴聊天与大模型直连，并支持从 GitHub Releases 自动检查更新。

## 功能特性

- **本地记账**：支持支出、收入、转账三类记录；多账户（微信、支付宝、银行卡、信用卡、现金等）；自定义收支分类；月度预算；支持编辑、删除、搜索账单与导出 JSON/CSV。
- **数据可视化**：
  - 首页：月度预算环、分区收支情况（按支出/收入分区查看分类组占比）、渠道收支概览、底部通栏近 7 日支出曲线。
  - 分析页：周期（周/月/年/全部）与分类环形图（带引线）、收支趋势折线/柱状图、月度消费日历热力图。
  - 第二页还内置「账单明细」视图，可按周期、类型与关键词筛选，点击账单可编辑或删除。
- **AI 聊天记账**：支持 DeepSeek、OpenAI、Gemini（OpenAI 兼容）、硅基流动、通义千问、Kimi、智谱 GLM、Ollama 及自定义 OpenAI 兼容接口；支持获取模型列表、连接测试、SSE 流式回复、思考过程展示、账本上下文注入，以及对话自动识别账单入账（`<accounting>` 协议）。未配置 API Key 时自动回退到本地离线规则。
- **主题与个性化**：多套主题色、深色模式、金额隐私隐藏、自定义 AI 名称/称呼/头像与系统提示词。
- **在线更新**：启动时或手动从 `umouyoumou-del/warma-ledger` 的 GitHub Releases 获取最新版本，发现新版本后应用内下载 APK，并把安装包交给 Android 系统包管理器（`PackageInstaller` 会话）确认和安装。
- **数据备份**：完整 JSON 备份导出/导入，CSV 账单导出，账号清空与恢复默认人设/头像。

## 截图

| 首页 | 渠道概览与支出曲线 | 账单明细 | 更新弹窗 |
| --- | --- | --- | --- |
| ![首页](docs/screenshot-home.png) | ![渠道与曲线](docs/screenshot-channels-curve.png) | ![账单明细](docs/screenshot-bills.png) | ![更新](docs/screenshot-update.png) |

## 版本与下载

当前仓库版本：**v2.1.2**（`versionCode 5`，支持 Android 7.0+）；最新已发布版本为 v2.1.1。

- Releases 页面：<https://github.com/umouyoumou-del/warma-ledger/releases>
- 安装包资源（最新发布）：`warma-ledger-v2.1.1.apk`
- 应用包名：`com.warma.ledger`

## 自动更新说明

应用启动后 1.5 秒会自动请求：

```
https://api.github.com/repos/umouyoumou-del/warma-ledger/releases/latest
```

- 通过对比 Release 的 `tag_name`（去掉前缀 `v`）与当前应用版本决定是否有更新。
- 发现更新时读取 Release Assets 中的 `.apk` 文件，支持点击「下载并安装」。
- 下载由 Android 原生端完成（`UpdateTasks.java`），带进度回调；下载完成后写入系统 `PackageInstaller` 会话，由系统包管理器处理安装确认和实际安装，应用侧可收到安装完成、取消或失败的结果。
- Android 8+ 要求发起安装的应用在清单中声明 `REQUEST_INSTALL_PACKAGES`，因此该声明仍需保留；它只表示允许向系统请求安装，不代表应用可以静默安装，系统仍会显示确认界面并按用户授权执行。
- 更新安装包必须使用与已安装应用相同的签名密钥，否则系统会阻止覆盖安装。

后续发布新版本时：

1. 修改 `app/src/main/AndroidManifest.xml` 中的 `android:versionCode`（递增整数）和 `android:versionName`（语义化版本，如 `1.0.1`）。
2. 运行 `python build_apk.py` 生成新 APK。
3. 创建新的 GitHub Release（tag 如 `v1.0.1`）并上传生成的 `.apk` 文件。

## 从源码构建

环境要求：

- Python 3.x（仅用标准库）
- JDK 17 或更高版本（需包含 `java/javac/jar/keytool`）
- Android SDK：`platforms;android-34` 与 `build-tools;34.0.0`（`aapt2`、`d8`、`zipalign`、`apksigner`）

配置环境变量（可选）：`JAVA_HOME`、`ANDROID_SDK_ROOT` 或 `ANDROID_HOME`。

```bash
python build_apk.py
```

脚本会：

1. 使用 `aapt2` 编译并链接资源、清单和 Web 资源；
2. 使用 `javac` 编译 Java 源码，并剥离 `MethodParameters` 属性以兼容 Android build-tools 34 的 D8；
3. 通过 `D8` 生成 `classes.dex` 并写入 APK；
4. `zipalign` 4 字节对齐；
5. 使用项目根目录的 `warma-release.jks` 签名（如不存在会自动生成）；
6. 输出 `warma-ledger-v<版本>.apk`、`沃玛记账-v<版本>.apk` 以及桌面上的 `沃玛记账.apk`。

> 签名密钥 `warma-release.jks` 不纳入 Git 仓库，请自行妥善备份；后续更新必须沿用同一密钥，否则无法覆盖安装。

## 项目结构

```
app/
  src/main/
    AndroidManifest.xml
    java/com/warma/ledger/   # WebView 容器、JS Bridge、更新下载与系统包管理器安装
    res/                     # 图标、主题、资源
    assets/www/              # 前端页面（HTML/CSS/JS）与图标/头像资源
build_apk.py                 # 无 Gradle 的轻量化打包脚本
docs/                        # 截图
```

## 许可

本仓库代码用于个人学习与自用；图标与角色头像等素材来自用户提供，相关角色及素材权利归原作者所有。
