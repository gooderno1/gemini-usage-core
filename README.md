# gemini-usage-core

供桌面应用、挂件和本地采集任务共用的非官方 Gemini 用量核心。第一种来源为 Antigravity CLI（agy）。查询沿用当前用户的 CLI 登录，不触发模型推理或修改订阅设置。包以固定 Git tag 维护，npm 包名为 `@lifeinhand/gemini-usage-core`。

## 使用

Node.js 22.13 或更新版本。开发时运行 `npm ci`、`npm run build`、`npm run verify`。下游在对应 Git 远端发布后安装 `npm install github:gooderno1/gemini-usage-core#v0.1.0-dev.1`，提交 package.json 和锁文件。源码安装时 prepare 编译 CommonJS 和类型声明。

```js
const { readAgyQuota, readAgyActivity } = require("@lifeinhand/gemini-usage-core");
const quota = await readAgyQuota(); // 在 async 函数内调用，可传 executable
const recent = readAgyActivity({ limit: 20 });
```

命令行 `gemini-usage quota` 输出当前额度，`gemini-usage activity` 输出最近更新的 20 个本机会话的 ID、父 ID、工作区 URI 和更新时间。开发仓库内用 `node dist/src/cli.js quota`。调用方决定刷新节奏、缓存、过期提示和展示。活动包含本机项目位置，只应在本机使用。

## 指标

- `parseAgyQuota` 校验成功状态、分组和桶结构，保留动态模型组、窗口 ID 和原始精度的剩余百分比；缺失或越界返回 null，真实 0 保留。resetAt 为 UTC 字符串或 null。示例：remaining_fraction=0.18 对应 18%。按窗口独立展示。
- `readAgyActivity` 以只读方式查询已保存的会话摘要，按最近更新时间返回。会话标题、正文、预览和原始摘要不进入采集。该清单不能还原历史每日活跃量。私有表结构随 CLI 演进，读取失败向调用方报告。
- `parseAgyTurnUsage` 接受 headless 成功终态 JSON 或 stream-json 终态 result，保留上游 total、输入、输出、缓存读、思考计数。缺失 total 或非成功终态返回 null。调用方提供可重放的轮次键，并以来源、会话、轮次联合去重。ACP 无可验证终态时保留未知，不从订阅下降或回复长度推算。
- 每种返回值含来源 agy，跨来源扩展按实际样本新增解析入口。活动、额度与逐轮 Token 分别采集；错误信息仅输出固定中文提示。

[官方额度命令](https://antigravity.google/docs/cli/commands/usage/) · [官方终态格式](https://antigravity.google/docs/cli/headless/)
