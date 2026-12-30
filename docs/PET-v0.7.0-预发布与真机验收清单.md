# PET v0.7.0 预发布部署与 iPhone / Android 真机验收清单

**适用范围**　从 v0.6.1、数据库 015 升到 v0.7.0、数据库 017。只在独立预发布项目执行。以下方框留给操作人，当前均待验收。常用预览库、生产库及现有推送任务不参与。

| 执行日期 / 负责人 | 独立项目标识 / HTTPS 域名 | 旧包、配置与备份编号 | 候选包 SHA-256 / 构建号 | 停写 / 恢复时间（北京） |
| --- | --- | --- | --- | --- |
| 待填 | 待填 | 待填 | 待填 | 待填 |

**停止切换的条件**　目标不明确、备份无法恢复、迁移或权限检查报错、前后数据或导出不一致、跨户可见、失效托管可读写、漏记或重复有效记录。出现任一项直接转到第 5 节。

## 1. 先准备独立环境

- [ ] 预发布的域名、Supabase 项目、数据库连接、Auth、邮件和推送配置都独立。用两个合成家庭准备 015 样本，至少有一户两人，含照护、托管、换缸、补货和私密备注。另留一个未加入家庭的浏览器做托管接收人。
- [ ] 保存 v0.6.1 应用、环境配置版本及切回方法。确认能将[托管备份](https://supabase.com/docs/guides/platform/backups)恢复到独立目标，范围覆盖 Auth、`public`、`pet_private`、函数、触发器和权限。记录恢复点及实际恢复耗时。先用恢复副本验证旧版登录、记录、回执和导出。
- [ ] 准备 Node.js ≥ 22、npm、psql、unzip 和 shasum。在空目录放入源码 ZIP 和校验文件，核对后解包。下列命令在同一个专用终端依次执行，任一步失败立即停下。

```sh
set -eu
umask 077
shasum -a 256 -c PET-0.7.0.zip.sha256
test ! -e PET
unzip -q PET-0.7.0.zip
cd PET
node -e "if (require('./package.json').version !== '0.7.0' || parseInt(process.versions.node) < 22) process.exit(1)"
npm ci --include=dev
work="$(mktemp -d)"
npm run db:plan -- --after=015
npm run --silent db:plan -- --after=015 --sql > "$work/upgrade.sql"
grep '^-- supabase/migrations/' "$work/upgrade.sql"
```

- [ ] 只应列出 [016_care_claims.sql](../supabase/migrations/016_care_claims.sql) 和 [017_handover_today.sql](../supabase/migrations/017_handover_today.sql)。清单脚本只读本地文件。起点不符时用[升级对照表](PET-数据库升级与恢复.md)，空库先启用 Auth 再按 001～017 安装。
- [ ] 按 [.env.example](../.env.example) 将 `NEXT_PUBLIC_SUPABASE_URL` 与 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 注入预发布构建和运行环境。`SUPABASE_SERVICE_ROLE_KEY` 仅注入同项目的可信服务端。`ADMIN_EMAILS` 可留空。修改公开变量须重新构建。凭据不用命令行明文传递，不入包。
- [ ] 配置邮箱密码登录。Site URL 用预发布 HTTPS 域名，允许回调 `https://预发布域名/auth/confirm`。确认注册使用 `{{ .ConfirmationURL }}`，重置密码套用 [recovery.html](../supabase/templates/recovery.html) 里的 `{{ .Token }}` [短码模板](https://supabase.com/docs/guides/auth/auth-email-templates)。Data API 只暴露业务所需的 `public`，保持 `pet_private` 私有。
- [ ] 配好 HTTPS 反代，保留原始 Host 和协议。关闭身份页、托管页及接口的共享缓存。网关、代理、错误收集和分析工具均不记录托管路径明文、邀请内容、请求体、Cookie、授权头及邮件确认参数。
- [ ] 在部署目标执行 `npm run build`，保留构建日志与版本。此时旧应用继续服务，新应用暂不接收流量。不要在预发布库运行 `test:db` 或 `test:e2e`。

## 2. 维护窗口内迁移和核对

- [ ] **留样。** 在旧版「我的 → 账号与数据」复验密码，下载两位户主和一位普通成员的 JSON。用代号 A、B、C 存到受限目录，依次命名为 `A-before.json`、`B-before.json`、`C-before.json`。A、C 为不同家庭户主，B 为 A 的家人。此后停止业务操作。
- [ ] **停写。** 打开维护页，挡住应用、托管和直接数据写入，暂停独立环境的提醒发送。等在途事务结束，记录最后一次写入并取得可恢复的最终备份。确认数据库执行记录到 015。
- [ ] **定位。** 在操作机的 `~/.pg_service.conf` 中配置独立的 `[pet_stage_070]`，按预发布控制台的直连或会话连接信息填写 `host`、`port`、`dbname`、`user` 和 TLS 设置。使用数据库所有者，密码走受保护的凭据配置或交互输入。先对照连接输出中的主机、项目标识和控制台，不能只看库名。

```sh
export PGSERVICE=pet_stage_070
psql -X -v ON_ERROR_STOP=1 -c '\conninfo'
psql -X -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user, now();"
```

- [ ] **确认起点并留存摘要。** 下列检查适用于有存量数据的 015 项目。核实上述连接后再执行。[只读脚本](../supabase/checks/snapshot_015.sql)扫描 14 张旧表，只输出非空表的行数和摘要，预留全表读取时间。

```sh
start_ok="$(psql -XqAt -v ON_ERROR_STOP=1 -c "
  SELECT to_regprocedure('public.change_supply(uuid,text,uuid,uuid,text,text,integer,integer)') IS NOT NULL
     AND to_regclass('public.care_claims') IS NULL
     AND to_regprocedure('public.handover_today(uuid,uuid)') IS NULL
     AND EXISTS (SELECT 1 FROM public.households);")"
test "$start_ok" = t
psql -XqAt -v ON_ERROR_STOP=1 -f supabase/checks/snapshot_015.sql > "$work/before.txt"
test -s "$work/before.txt"
```

- [ ] **顺序执行一次。** 016 新增接手表、权限、函数与清理触发器，017 新增只读交接函数。合并 SQL 已含[安装核对](../supabase/checks/verify_install.sql)。每个迁移自行提交，不加 `-1`。只在当前会话设置[锁等待与语句超时](https://www.postgresql.org/docs/17/runtime-config-client.html)，使用 [ON_ERROR_STOP](https://www.postgresql.org/docs/17/app-psql.html) 在首个错误处中止。

```sh
psql -X -v ON_ERROR_STOP=1 \
  -c "SET lock_timeout = '2s'; SET statement_timeout = '30s';" \
  -f "$work/upgrade.sql"
```

- [ ] 确认返回 `installed = PET 017`。若 `possible_legacy_invite_channels` 非零，先按[升级与恢复](PET-数据库升级与恢复.md)核查历史来源。保持停写，比较前后摘要，`diff` 应无输出，新表应为空。出现偏差立即保留现场。

```sh
psql -XqAt -v ON_ERROR_STOP=1 -f supabase/checks/snapshot_015.sql > "$work/after.txt"
diff -u "$work/before.txt" "$work/after.txt"
test "$(psql -XqAt -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM public.care_claims')" = 0
```

## 3. 切换前只开放验收入口

- [ ] 在已构建的目录运行 `npm start -- -H 127.0.0.1 -p 3000`，或在部署平台启动相同构建。反代先只向验收人开放。检查 `/login` 能打开、未登录访问 `/profile` 回登录页、无会话读取 `/api/handover/today` 返回 401。确认两项新 RPC 已可用。
- [ ] 在 v0.7.0 对同三个账号重复下载，保存为 `A-after.json` 等。另开终端在保存六个 JSON 的受限目录内运行下列命令。只排除文件生成时间，保留格式版本、邮箱、数组顺序和全部业务字段。检查通过后再开放测试写入。

```sh
node --input-type=module <<'NODE'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
for (const id of ['A', 'B', 'C']) {
  const read = stage => {
    const doc = JSON.parse(readFileSync(id + '-' + stage + '.json', 'utf8'))
    if (doc.version !== 1 || !doc.email || !doc.data || !Number.isFinite(Date.parse(doc.exported_at))) throw Error(id + ' 文件格式异常')
    delete doc.exported_at
    return doc
  }
  const before = read('before')
  const after = read('after')
  if (after.data.household?.role !== (id === 'B' ? 'member' : 'owner') || !isDeepStrictEqual(before, after)) throw Error(id + ' 导出不一致')
  console.log(id + ' 通过')
}
NODE
```

- [ ] 另核对 A、C 各自只有本户数据，B 只有本人家庭身份和自己的记录。三份均不得包含托管令牌、邀请码、设备凭据或照护接手信息。验证后清理临时下载和手机副本，仅留脱敏结果。
- [ ] 先验证无系统推送配置时首页铃铛和日历可用。如需实测系统通知，为应用和可信发送进程注入独立的 `PET_PUSH_PUBLIC_KEY`、`PET_PUSH_PRIVATE_KEY`、`PET_PUSH_SUBJECT`，重启对应进程。发送进程还需项目 URL、服务端密钥和含 `tsx` 的依赖。使用专用测试设备触发 `npm run reminders:send`，一次只处理一批。需要持续验证时在预发布可信环境每分钟执行一次，验收后停止，避免与其他实例重复调度。

## 4. iPhone / Android 真机验收

使用独立 HTTPS 预发布地址。首轮 iPhone 登录 A，Android 登录 B，然后互换设备复核接手、交接和通知。C 使用独立浏览器。托管人使用未登录且与 A/B/C 分开的浏览器会话。准备不同的合成昵称、照片和病历标记。表内每项分别记录「通过 / 失败 / 未测」及证据编号。

| 设备 | 机型 / 系统 / 浏览器版本 | 网络、时间与操作者 | 异常编号与复测结果 |
| --- | --- | --- | --- |
| iPhone · Safari、主屏幕 Web App | 待填 | 待填 | 待填 |
| Android · Chrome，优先中低端机 | 待填 | 待填 | 待填 |

| 路径 | 操作与通过标准 | iPhone | Android |
| --- | --- | --- | --- |
| 01 注册与入户 | 用额外测试账号注册并在同一浏览器确认邮件。新建家庭，首次建档选早晚两餐。家人从「加入家庭」确认称呼，邀请码重用失败。验证找回密码的短码只能用一次。 | □ | □ |
| 02 档案与输入 | 用相册或相机选 6 MiB 内的 JPEG 或 PNG，保存后重新打开。试中文输入、大字体、缩放和键盘收起，底部导航及保存按钮可达。取消授权或选不支持的文件时应可恢复。 | □ | □ |
| 03 同时接手 | A、B 在「照护 → 今日待办」同时点同一顿的「我来做」。只有一人成功，另一端刷新可见称呼，进度不变。本人「交回」后换另一人接手。单人家庭和随手记没有接手按钮。 | □ | □ |
| 04 到期与完成 | 单独一项接手后等到期，最长 10 分钟，出现先核对提示。另一项由家人或获授权的朋友打卡，双方刷新后只增一条有效记录，接手消失。撤销打卡恢复待办，旧接手不恢复。 | □ | □ |
| 05 今日交接 | A 在「我的 → 限时托管」为同一只宠物签两份不同任务的托管，分别接收并记录，家人另记一项。点「查看今日交接」，按授权区分本次、另一份及家人，随手记不抵扣计划。撤销最新回执后重新核对，点「查看全家待办」能继续操作。 | □ | □ |
| 06 权限与失效 | B、C 看不到 A 的管理与小结。朋友接收前只见称呼和截止时间，接收后只见获准内容，不见家庭病历和接手人。第二个浏览器不能再接收。分别让一份自然到期、另一份被撤销，原表单提交、刷新和原链接都失效，无新增记录。A 当日仍可在「已结束的托管」回看。 | □ | □ |
| 07 弱网重试 | Wi-Fi 与移动网络切换，提交按需补记时断网。出现结果未确认后，在同一照护页关窗重开，原内容重试，历史只留一笔。「另记一次」经确认才新增。朋友断网期间由家人完成另一项，重连后旧错误消失，未确认的提交仍可核对。未触发响应丢失时记录为未测。 | □ | □ |
| 08 北京时间跨日 | 23:59 打开数值表单，填到一半切后台。过零点返回，输入仍在，核对原日补记与今日新记选项。分别用两份草稿验证日期，已有记录不能重复完成，昨日接手不延续。未跨真实日界时保留未测。 | □ | □ |
| 09 换缸与趋势 | 两端打开同一鱼群的换缸表单，一端先保存，另一端提交后只能返回核对。历史只有一次迁移、原缸快照不变。按相反顺序补同日早晚两个数值，趋势按实际时间连线。 | □ | □ |
| 10 历史与补货 | 预置超过 10 份已结束托管及一份超过 10 条的回执，展开、翻页、刷新，无重复。照护历史跨 30 条翻页。两人同时点同款「我来买」，仅认领人能记买好，金额和到期日正确，不改变照护进度。 | □ | □ |
| 11 全家提醒 | 切到单宠时，另一只宠物到点仍提示。只推迟一项 15 分钟，其余提醒保留。检查日历文件不含姓名、任务名、病历，支持导入时核对时段。 | □ | □ |
| 12 系统通知 | iPhone 通过 [Safari 添加到主屏幕再打开](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)，Android 用 Chrome。由用户点按授权。分别测拒绝、允许、前台、后台、锁屏、免打扰、家人已完成、退出后不再发送。点通知回全家待办，锁屏仅有通用文案。记录计划时间、服务接收时间、手机展示时间。 | □ | □ |
| 13 家庭边界 | A 移除额外加入的测试成员，该成员再用旧页面不能读写或接手。C 看不到 A 的档案、补货和托管。用单独的可丢弃家庭验证注销交接，旧邀请、旧托管及原账号失效。不要在留样家庭执行删除。 | □ | □ |

验收记录只留环境代号、步骤号、时间、预期、实际和脱敏证据。模拟浏览器结果不能代签真机。系统通知未通过时暂停发送、移除预发布推送配置并重启，复验首页与日历，记录降级和未测项。其余关键项失败或未测，保持预发布状态。

## 5. 异常中止与回滚

先关闭测试写入和发送任务，记录故障时间、最后成功的迁移编号、应用构建号和备份点。保留故障实例及切换后的新增数据。不要直接删除表、触发器或函数。

| 情况 | 处理顺序 |
| --- | --- |
| 016 等锁超时或执行失败 | 保持旧应用。失败会话如仍在事务内先 `ROLLBACK`。确认 016 未提交、017 不存在，旧表摘要一致。查清未结束的写入并等待其结束，再从 `--after=015` 执行。 |
| 016 已提交，017 失败 | 核实 016 的表、函数、策略及两个清理触发器均完整，且 017 未创建。用 `npm run --silent db:plan -- --after=016 --sql > "$work/retry.sql"`，按第 2 节的超时和报错停止选项只执行该文件。 |
| 017 已提交，核对失败或连接中断不明 | 先对照各次 COMMIT 回执、数据库对象及[安装核对](../supabase/checks/verify_install.sql)。若两次均已提交，只重跑只读核对与摘要，不能重放迁移。状态不明或数据不同则保留现场，在独立恢复目标排查。 |
| 只有新应用异常，库正常 | 暂停写入，核对是否有人接手，人工确认待办。先在副本验证旧包登录、导出及关键写入，再切回 v0.6.1 对应构建和配置。旧版不显示接手与交接，须向验收人说明。保持 017，避免直接降库。 |
| 数据异常且切换后没有新写入 | 用确认过的 015 备份恢复到独立目标。核实 Auth、权限、档案、环境快照、回执、三账号导出和旧版登录，再将 v0.6.1 指向该目标。地址或公钥变更须重建应用。 |
| 已有新写入或权限异常 | 立即隔离受影响入口，保留当前库快照。按停写点、记录编号、请求编号及时间对照新增、更正、撤销、接手、授权和账号变化。在恢复副本核对差异并验证修复或补回，确认无遗漏、无重复及授权未复活后再切回。禁止旧快照覆盖新写入。 |

- [ ] 回滚后先用合成账号复核登录、分户、单次打卡、失效托管、导出和提醒，再恢复约定范围的访问。记录实际恢复时间和未解决事项。
- [ ] 最终记录两台设备结论、备份恢复证明、迁移回执、数据比对、推送开关及遗留项。确认后再决定是否开始[厦门 10 户、14 天试点](PET-下一阶段与上线清单.md)。本清单不授权发布到生产环境。
