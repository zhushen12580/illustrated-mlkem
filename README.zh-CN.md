# 图解 ML-KEM

一次真实后量子密钥交换里的每个字节，都在浏览器里实时算出来，点一下就能看到它从哪里来。

[English](README.md) | 简体中文

**在线演示：尚未上线。** 仓库公开并开启 GitHub Pages（见[部署](#部署)）后，页面地址是 `https://zhushen12580.github.io/illustrated-mlkem/`。在此之前，请按[快速开始](#快速开始)从源码在本地运行。

![点击 ek[1]，t̂ 中被它编码的两个系数高亮，侧栏逐级列出它一直到种子 d 的来源](docs/images/demo.png)

*点击 ek[1]：它打包的两个 t̂ 系数被高亮，侧栏沿着来源链一级级追溯到种子 d。*

页面用真实参数完整跑一次 ML-KEM-768（FIPS 203）密钥交换：KeyGen → Encaps → Decaps，默认输入取自 NIST 官方测试向量。整个过程大约 21000 个字节和多项式系数全部摆在页面上，每一个都能追溯来源。最后一节讲 TLS 1.3：X25519MLKEM768 在 ClientHello 里那 1216 字节的 `key_share` 是怎么拼出来的。

## 功能

- **真实参数，官方向量。** 默认例子的 ek（1184 字节）和 dk（2400 字节）与 NIST ACVP keyGen tcId 26 逐字节一致；c 是 1088 字节，K 是 32 字节。
- **点击溯源。** 选中任意一个字节或系数：直接来源实底加框，间接来源浅底，侧栏逐级列出来源链，每一步都有「跳到」链接。拼接、切片、ByteEncode/ByteDecode（精确到位）、Compress/Decompress 和 NTT 域乘加都给出精确下标；哈希、XOF 和采样的来源是整个输入，NTT 的来源是整条多项式，因为这些运算本来就把输入全部混在一起。
- **实时交叉校验。** 每次交换都用 [@noble/post-quantum](https://github.com/paulmillr/noble-post-quantum) 再算一遍，徽章显示两套实现的 ek、dk、c、K 是否一致。
- **自己改种子。** 可以编辑 d、z、m，或者换一组随机种子。输入不合法时就地提示错误，当前结果保留不动。
- **隐式拒绝。** 打开「篡改密文」开关，Decaps 前会翻转 c[0] 的最低位，可以亲眼看到 Decaps 不报错，而是返回伪随机密钥 K̄ = J(z‖c)。
- **TLS 里的 X25519MLKEM768。** 1220 字节的 KeyShareEntry = `11 ec 04 c0` ‖ ek ‖ X25519 公钥（RFC 7748 §6.1 中 Alice 的公钥）。点击其中的字节，可以追溯回 ek。
- **键盘和手机都能用。** Tab 进入网格，方向键移动，Enter 选中，Esc 取消；窄屏下溯源面板固定在底部。
- 每张字节卡片都能**复制为十六进制**。
- **纯静态页面。** 没有后端，没有网络请求，不存任何数据，所有计算都在页面里完成。

## 快速开始

需要 Node.js 22 和 npm 10，不需要 API key、账号或环境变量。

在本仓库源码的根目录（含 `package.json` 的那个目录）里运行：

```powershell
npm ci
npm run dev
```

打开 http://localhost:5173/illustrated-mlkem/。

GitHub 仓库目前还没有公开，克隆时会要求登录凭据。仓库会和在线演示同时公开，之后可以用 `git clone https://github.com/zhushen12580/illustrated-mlkem.git` 获取源码。

## 使用

生产构建并本地预览：

```powershell
npm run build
npm run preview
```

打开 http://localhost:4173/illustrated-mlkem/。

页面上可以：

- **点击任意格子**（字节或系数）。侧栏逐级列出来源链：每一步写明它由哪些步骤算出（比如 σ ← d，再到 s ← σ），并附「跳到」链接。按 Esc 清除。
- **改种子**：编辑 d、z 或 m（各 64 个十六进制字符）后点「重算」；点「换个随机种子」随机生成；点「恢复 NIST 向量」回到默认例子。
- **篡改密文**：勾选「篡改密文（翻转 c[0] 最低位）」，Decaps 前翻转 c[0] 的最低位。
- 每张字节卡片都有「复制」按钮，把值复制为小写十六进制。

![页面顶部：一致性徽章、d/z/m 三个种子输入框和 KeyGen 的开头](docs/images/overview.png)

![打开篡改开关后，Decaps 显示 c′ ≠ c，返回 K̄ = J(z‖c)；下面是 TLS 一节的开头](docs/images/implicit-rejection.png)

![KeyShareEntry：11 ec 04 c0，然后是 ek，最后是 X25519 公钥；第 4 字节追溯到 ek[0]](docs/images/tls-key-share.png)

## 实现原理

- `src/mlkem.ts` 是我们自己写的 ML-KEM-768：NTT、采样、压缩、编码、K-PKE、KeyGen、Encaps、Decaps。FIPS 203 的每一步都可以记录成一个 `Step`：它的值、对应的算法行号，以及一个 `sources(i)` 函数，说明第 `i` 个值由哪些格子算出。
- `src/trace.ts` 沿着这些函数做广度优先搜索，找出一个格子的全部直接来源和间接来源，再把涉及的步骤分级，保证每一步都排在它所喂给的步骤下面。
- `src/exchange.ts` 把 KeyGen、Encaps、Decaps 和 TLS key share 串成一次完整交换，并和 @noble/post-quantum 的结果比对。
- `src/view.ts` 把每个值渲染成普通的 DOM 格子，点击和按键都用事件委托处理，没有用 UI 框架。

在 Chromium 里，一次重算加渲染远不到一秒。

## 测试

单元测试离线运行，用的是提交在 `test/vectors/` 里的向量文件：

```powershell
npm test
```

端到端页面测试（Playwright，只用 Chromium）。它会自己构建站点，并在 4173 端口启动预览服务，所以先停掉占用这个端口的服务：

```powershell
npx playwright install chromium
npm run test:e2e
```

测试覆盖：

- **NIST ACVP 向量**：`test/vectors/` 里是 [usnistgov/ACVP-Server](https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files) 在 commit `c719d09ba78c58c8a2083f0967c23fafb2e088bc` 的 ML-KEM-768 用例（`ML-KEM-keyGen-FIPS203`、`ML-KEM-encapDecap-FIPS203`）。测试全部跑一遍：25 条 keyGen、25 条 encapsulation、10 条 decapsulation，其中 5 条用篡改过的密文验证隐式拒绝。
- **与 @noble/post-quantum 交叉校验**：100 组由 SHAKE256 确定性生成的种子，ek、dk、c、K 都必须与 noble 一致，包括对篡改密文做 Decaps。
- **溯源一致性**：每个插桩步骤的最终值等于普通接口的返回值；溯源映射也有单元测试（例如 ek[1] ← t̂[0] 的系数 0 和 1）。
- **浏览器里**：默认例子用的是 ACVP keyGen tcId 26 的 d 和 z，所以 ek 和 dk 与官方答案一致。Encaps/Decaps 这一对接在这个 ek 之后，ACVP 里没有现成答案，由徽章用 noble 实时校验。

## 免责声明

这是教学实现，不是常数时间，也没有侧信道防护，请勿用于生产。

## 部署

`npm run build` 只往 `dist/` 写静态文件，base 路径是 `/illustrated-mlkem/`。

`.github/workflows/pages.yml` 在每次推送到 `main` 时部署：执行 `npm ci` 和 `npm run build`，上传 `dist/` 并发布到 GitHub Pages。仓库是私有时这两个 job 会跳过。首次使用前，在 **Settings → Pages → Source** 里选 **GitHub Actions**。

## 许可证

[MIT](LICENSE)

Built with Claude Code & Codex
