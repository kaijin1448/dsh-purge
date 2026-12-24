import { reapplyInstalled } from "./reapply.js";

// 这条 CLI 只由 update.js 的 self-update 在新进程里调用 —— 是用户主动升级插件后的重打，
// 必须越过「刚还原过官方包」的 marker，否则升级会静默变成 0 条 applied。
const result = await reapplyInstalled({ ignoreRevertedMarker: true });
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exit(result.ok ? 0 : 1);
