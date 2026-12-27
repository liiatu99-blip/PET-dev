# PET · 宠物家庭照护与同城约遛

PET 是一款移动端优先的家庭宠物照护工具。家人可以共用一张清单，记录进食、洗护、观察和体重，换缸后仍能追溯原有记录。临时请朋友帮忙时，只授权指定时段和任务。第五阶段加入首次照护引导、全家剩余任务提示、日历与系统提醒、密码找回、数据导出和账号注销。约遛与数据看板仍是占位页。

0.5.1 是第五阶段维护版。弱网下重试建档和添加任务可以复用上一次的结果，家人同时编辑时会提示内容已更新。补记可以查看完整任务名，多宠清单支持横滑和翻页，长表单滚动时可随时关闭。

本地验收范围、厦门试点建议和双端发布准备见[下一阶段与上线清单](docs/PET-下一阶段与上线清单.md)。

## 本地启动

使用 Node.js 22 或更高版本和 npm。在项目根目录运行以下命令。

```sh
npm ci
cp .env.example .env.local
```

1. 数据库迁移按 [001_init.sql](supabase/migrations/001_init.sql) → [002_pet_transfers.sql](supabase/migrations/002_pet_transfers.sql) → [003_pet_breed.sql](supabase/migrations/003_pet_breed.sql) → [004_companion_breeds.sql](supabase/migrations/004_companion_breeds.sql) → [005_daily_care.sql](supabase/migrations/005_daily_care.sql) → [006_family_invites.sql](supabase/migrations/006_family_invites.sql) → [007_handover.sql](supabase/migrations/007_handover.sql) → [008_pet_growth.sql](supabase/migrations/008_pet_growth.sql) → [009_first_care.sql](supabase/migrations/009_first_care.sql) → [010_accounts.sql](supabase/migrations/010_accounts.sql) → [011_reminders.sql](supabase/migrations/011_reminders.sql) → [012_form_safety.sql](supabase/migrations/012_form_safety.sql) 顺序执行。在 SQL Editor 里用数据库所有者身份只执行尚未应用的文件。已完成第五阶段的数据库只需追加 012，再启动新版应用。迁移依赖 Supabase Auth 的 `auth.users` 与 `auth.sessions`，迁移所有者需要相应读写权限。保留 `public` 的 Data API 访问，`pet_private` 不加入暴露的 schema。
2. 填写 `.env.local` 的两个公开变量，URL 和密钥必须来自同一项目。未配置时可以构建并查看登录界面，提交表单会显示“账户服务还未配置”。
3. 在 Supabase Auth 启用[邮箱密码注册](https://supabase.com/docs/guides/auth/passwords)。本地开发的 Site URL 填 `http://localhost:3000`，将 `http://localhost:3000/auth/confirm` 加入 [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)。更换域名或端口时同步更新两项。
4. 运行 `npm run dev`，打开 [本地应用](http://localhost:3000)。使用注册时的浏览器完成邮件确认，保留默认邮件模板的 `{{ .ConfirmationURL }}` 链接即可。若项目已关闭邮件确认，注册成功后会直接进入建家页。

| 环境变量 | 用途 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | 项目 API 地址，登录和建家必填 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 同项目的 anon 或 publishable 公钥，登录和建家必填 |
| `SUPABASE_SERVICE_ROLE_KEY` | 仅用于可信服务端的托管、账号注销、提醒设备管理与发送。使用同一项目的密钥 |
| `ADMIN_EMAILS` | 预留管理邮箱列表，当前可留空，不赋予管理权限 |
| `PET_PUSH_PUBLIC_KEY`、`PET_PUSH_PRIVATE_KEY` | 可选，系统通知使用同一对 VAPID 密钥。客户端只取得公钥 |
| `PET_PUSH_SUBJECT` | 可选，发送者的 `mailto:` 联系邮箱或 HTTPS 联系地址 |

生产构建前设置好公开变量，运行 `npm run build` 和 `npm start`。修改公开变量后重新构建。部署时将站点与确认回调更新为实际 HTTPS 地址。请勿提交 `.env.local` 或把服务端密钥写入任何 `NEXT_PUBLIC_` 变量。

**找回密码和注册确认使用不同模板。** 注册确认继续使用链接。请把 Supabase Auth 的 Reset Password 模板替换为 [recovery.html](supabase/templates/recovery.html)，保留 `{{ .Token }}` 数字验证码。可对照[邮件变量说明](https://supabase.com/docs/guides/auth/auth-email-templates)。仅配置默认链接模板时，用户无法在 PET 的找回密码页取得所需短码。

## 页面与访问规则

| 地址 | 本阶段行为 |
| --- | --- |
| `/login`、`/register` | 邮箱密码登录、注册，支持密码显隐、校验提示和等待邮件确认 |
| `/forgot-password` | 输入邮箱后用一次性短码设置新密码，再重新登录 |
| `/account` | 已登录即可访问。改密、导出、注销，未建家时也有入口 |
| `/auth/confirm` | 服务端处理确认链接，只跳转到本站首页或登录页 |
| `/onboarding` | 未建家时创建家庭，或用户主发的家庭邀请码预览并确认加入 |
| `/` | 空家庭可直接建首档并选照护安排。已有档案展示今日待办、最近一次执行人和时间、全家进度、随手记、补记和提醒 |
| `/profile` | 查看成员、改称呼、邀请和退出家庭、移除成员、退出登录 |
| `/pets` | 按个体、群体、环境筛选。个体显示年龄和最新体重，群体显示数量 |
| `/pets/new`、`/pets/[id]/edit` | 建档、编辑。10 类伙伴可按图选种类或手动填写。建档后可选常用模板、跳过或稍后补选 |
| `/pets/[id]` | 基本资料、称重、照护模板、环境迁移或当前成员、历史记录和数值趋势 |
| `/walks`、`/dashboard` | 保留第一阶段占位页 |
| `/profile/handover` | 仅户主管理。选对象、任务、截止时间，预览、签发链接、查回执、撤销授权和误记 |
| `/handover/[token]` | 服务端验证邀请并转到不含原令牌的会话页。照护人无需注册或加入家庭 |
| `/handover/session/[scope]` | 需要对应的 HttpOnly Cookie。接收后只能填写授权范围内当天的任务 |

匿名访问家庭页面会进入登录页。已有家庭的账号再次登录时直接回到照护页。如果一个账号已有多条成员记录，当前按加入时间和家庭 ID 取第一条。渠道邀请码只记录来源，不会凭此加入别人的家庭。

## 试用每日照护

1. 用第一个账号创建家庭，在「我的」里设置称呼。在「照护」页点一个伙伴，选择个体、群体或生活环境，填名称、勾选照护安排、调整时间。也可全部取消或直接打开完整表单。首档和勾选的模板一起保存。在「档案」里可继续添其他伙伴、填品种和上传照片。开通每周任务时要选择星期。旧周任务在选择星期前显示设置提示。
2. 点「照护」切换单个档案或全家。点空圆圈完成一次任务，点「记录」填数值或观察。带计划时间的任务按时间排序。早饭和晚饭使用不同模板。按需任务可多次新增，不计入今日计划进度。
3. 从「我的 → 邀请家人」生成 24 小时有效的一次性家庭邀请码。用另一个浏览器和未建家的账号选择「加入家庭」，核对家庭名称和权限后填写称呼。新成员能查看和编辑家庭档案及病历。户主可撤销未用邀请或移除成员，普通成员可以退出，户主不能退出。已建家的账号不会切换家庭。
4. 两人同时记录同一个计划任务，只有一笔生效。首页进入、恢复前台和重新联网时核对，前台每 30 秒检查一次。最近一次记录可点开定位当天明细。首页铃铛可开启本机到点提示，设免打扰时段或稍后 15 分钟提醒。也可单独选择系统通知或下载日历。断网后没有后台写入队列，重试时以保存结果为准。
5. 点「补记」填实际日期和时间，按北京时间确认所属日期。换缸前的补记从后一次迁移的来源环境还原。早于建档时间时无法确认所在环境，显示“未记录”。在当天列表或历史里，可更正自己的数值和文字，也可撤销并重记。旧版本继续显示，更正和撤销不会重复计入趋势。升级前缺少可验证来源的记录只读。

## 提醒的三种方式

- **首页**　无需推送配置。只在照护页提示当前清单的到点计划，支持免打扰和稍后提醒。
- **日历**　通过铃铛下载 [iCalendar](https://datatracker.ietf.org/doc/html/rfc5545) 文件，导入手机日历。包含合并后的全家每日、每周固定时段，不带姓名和任务明细。它是一份静态副本，打卡、改期、免打扰或删除账号不会更新手机中的日程。改期请先清理旧日程。
- **系统通知**　在独立 HTTPS 部署启用，用户主动授权后才订阅。iPhone 可用 Safari 将站点添加到主屏幕后再打开，参见 [WebKit 说明](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) 和 [安全上下文要求](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification)。不支持的环境仍可用首页和日历。服务工作线程仅处理通用通知和点击跳转，不缓存家庭数据。

在可信终端运行 `npx web-push generate-vapid-keys` 生成一对密钥，安全注入三个 `PET_PUSH_*` 变量。应用和发送端使用相同配置。发送端还需要 `NEXT_PUBLIC_SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` 和完整 npm 依赖（含 `tsx`）。在进程环境中显式注入变量，独立脚本不读取 Next.js 的 `.env.local`。

`npm run reminders:send` **只处理一批**。正式试点需要在可信服务器上每分钟触发一次，本仓库不会自动启动调度。每批最多 100 个设备，按北京时间查最近五分钟有计划、未记录且不在免打扰时段的任务。一次领取同设备最新到期时段，临时故障最多尝试三次，失效订阅会移除。服务端接收数不代表手机已展示。实机须另验联网、锁屏、后台、权限被关、退出登录与家人已完成的情形。

## 账号与家庭资料

- 在「我的 → 账号与数据」复验当前密码。改密成功后重新登录。找回密码使用独立的临时认证会话，页面不会将验证码写入地址。
- JSON 下载含本人邮箱。户主可导出家庭档案（含照片和私密备注）、模板、记录、迁移及托管摘要。普通成员导出自己的家庭身份及本人照护记录，未建家时仅有账号资料。排除密码、邀请码、托管链接、设备凭据。导出文件含隐私，请自己保管。
- 注销普通成员后，家庭记录保留，执行人改为“已注销家人”。多成员家庭的户主先指定另一位成员接任，现有家庭邀请及有效托管随交接作废。唯一成员需输入“注销并删除家庭”，才会一并清除该家庭的业务数据。账号删除与家庭变更同事务执行。针对[删除账号后已签发凭据的有效期](https://supabase.com/docs/guides/auth/managing-user-data)，再次建家和加入家庭时核对身份仍然存在。

## 试用限时托管

1. 户主打开「我的 → 限时托管」，也可从某个档案的照护模板下进入。每份链接选一个个体、群体或环境，勾选要交给朋友的任务，填写照护人称呼和结束时间。可以单独写叮嘱。托管结束前没有排期的每周任务在选择器中置灰。「预览朋友看到的内容」使用同一套清单组件，预览不会签发链接。时间按北京时间计算。
2. 链接只在生成时显示一次，复制或通过系统分享私发给对方。未接收前，持有链接的人都能先接收。称呼只用作署名，不能核实身份。聊天软件预览链接不会接收。首次明确点「接收托管」后，其他浏览器不能再使用同一链接。清空 Cookie、换浏览器或丢失链接时，由户主撤销再签发。
3. 接收后仅显示签发时的档案名称、物种、类型对应的通用插画、授权任务与叮嘱。不加载家庭照片、品种、成员、病历、年龄、体重历史和其他任务。每日和当日周任务同步是否完成及时间，按需任务显示当前托管人今天的提交次数。修改或停用模板，旧链接即失去该任务的权限。
4. 户主在托管清单查看回执。误记可单独撤销，历史会留痕。撤销整份托管或到期后，后续读写都会被拒绝，已提交的记录保留。接收后的前台清单每 20 秒核对，回到前台或手动刷新也会核对。

## 成长记录

- 在新建或编辑档案的「基本信息」填写生日或估计的岁数、月数。系统按北京时间计算年龄，估计年龄显示“约”。仅估算时保留推算基准，不把它展示为真实生日。性别、绝育和到家日期均可留空。群体可填数量与到家日期，环境可填启用日期。
- 新建个体可同时填写首次体重，任一字段不合法会整体回滚。详情「记体重」可追加或补记称重时间，直接称重支持克、千克和最多四位小数。可更正或撤销自己记录的体重，当前值和曲线按称重时刻计算。更正与撤销保留旧值，建档前的补记不猜测历史环境。
- 数值模板可勾选「同步到体重曲线」。只归入勾选后写入的记录。记录保留原单位，曲线统一到最近一次有效记录的克或千克。喂粮量等其他任务不参与体重计算。

## 档案与追溯

- 需要绑定环境时，先创建环境档案，再给个体或群体选择所属环境。类型沿用初始迁移的列级权限，建档后固定。最近打开的对象只在浏览器保存 ID，键为 `paw:lastViewedPetId:<用户 ID>:<家庭 ID>`，不记录姓名和病历。
- 个体、群体可以先点“按名字找”跨物种搜索，再自动带回物种与品种。也可先点物种，再打开图鉴。每类先展示常见的 12 项，选择“全部”后，猫犬按拼音首字母浏览，其余物种按分组筛选。支持中文、别名、全拼、拼音首字母和英文。搜不到可手填 40 个字以内的名称，也可不选。环境档案可以设物种，不设品种。
- 品种独立保存于家庭字段 `pet_units.breed`，不进入 `public_bio` 或七列公开视图。插画来自本地目录，数据库不保存插画路径。旧档案里写成物种的“英短”“边牧”“虎皮鹦鹉”等可直接匹配，不批量改动旧数据。切换物种时清空已选品种。上传的照片优先，点击“默认头像”恢复品种插画。
- 未选品种或自填名称没有对应插画时，按档案类型和物种匹配蜡笔头像。水族环境没有成员时显示空缸插画。点插画会出现音符、泡泡或爱心。点“上传照片”换成自己的照片，已有照片可点击更换。填完名称和物种就能点右上角的“保存”，也可以继续填写公开名片和家庭私密信息。上传支持 6 MiB 以内、最多 3200 万像素的静态 JPEG、PNG 和 WebP。服务端用 Sharp 重新编码为 256 × 256 的 WebP，数据地址存入 `avatar_url`。不需要对象存储或本机持久文件。
- 公开简介按 `personality`、`size`、`play_styles`、`intro` 写入 `public_bio`。私密内容以带版本号的 JSON 文本保存在 `private_medical_notes`，支持 `allergies`、`medical` 和 `feeding`。旧版普通文本会显示在病历备注内。
- 照护模板支持打卡、数值和文本，周期值为 `daily`、`weekly`、`custom`。犬的早晚喂粮分为两条模板。鸟类和爬宠的温度与湿度分开记录。新建的“周六换水”按周六安排，其余每周推荐项的星期也会在勾选前显示。推荐项按档案类型、物种和部分种类确定。例如兔子提供补充牧草，六角恐龙提供水温和水质观察，蛇与守宫提供蜕皮记录。首次跳过或漏选可在详情页点“从常用模板添加”。同名模板含停用项会从候选中排除。
- 建档、首笔体重和常用模板的网络重试均在数据库事务中处理。一次表单提交使用同一个请求编号。若先前已保存又改了输入，返回档案核对后再编辑。手动另建同名任务仍然允许。修改档案或模板遇到版本冲突，请先复制需要保留的内容，再载入最新版本。
- 首页面板打开后，若家人已记录同一项每日或每周任务，表单会保留当前输入并显示已提交的数值。按需记录仍可多次提交。断网期间输入保留在当前打开的表单中，刷新或关闭后不会保留。
- [迁移接口](src/app/api/pets/[id]/transfer/route.ts) 使用当前会话调用[数据库函数](https://supabase.com/docs/guides/database/functions) `transfer_pet_unit`。函数通过 [PostgreSQL 行锁](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)锁定对象并核对原位置，随后由触发器记录新旧环境和备注。编辑档案改变绑定也会留痕。建档时的初始位置不算迁移，重复位置不会增加记录。
- 历史记录通过 `pet_unit_id` 汇总，按实际照护时间与迁移时间倒序显示。新记录保留写入时的模板名称、单位和环境名称。旧记录按 `habitat_snapshot_id` 解析对应环境，绝不回填当前环境。同一模板改单位后分开画线，保留零值和停用模板的历史。

## 服务端与数据边界

- [客户端目录](src/lib/supabase) 区分浏览器、请求级服务端和仅服务端可导入的管理客户端。[代理](src/proxy.ts) 刷新会话，页面及建家操作通过 `auth.getUser()` 核验身份。可对照 [Supabase 的 Next.js 服务端接入说明](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs)。
- [建家操作](src/app/actions.ts) 调用 `create_household`。数据库从 `auth.uid()` 获取用户，按账号给事务加锁，原子写入家庭和首位 `owner`。同一账号重试会返回已有家庭。家庭名限制 1 至 50 个字符，渠道邀请码最多 64 个字符，留空写入 `direct`。
- 十张业务表都启用[行级安全策略](https://supabase.com/docs/guides/database/postgres/row-level-security)。通过私有函数核对成员关系，防止成员表递归。客户端不能自行添加成员或改角色。托管授权表不向客户端开放令牌或浏览器凭据。
- `public_pet_cards` 和其底层函数只向当前家庭成员返回该家庭的七列草稿。匿名和外部家庭查不到草稿。禁止直接或间接公开 `private_medical_notes`、品种和邀请信息。后续发布需单独设计明确授权。
- [照护接口](src/app/api/pets/[id]/care/route.ts) 使用当前用户调用 `save_care`。数据库锁定成员、档案和模板，验证版本与日期，生成署名和环境快照。客户端不能直接写入照护记录和迁移历史，也不能物理删除档案或模板来抹掉历史。计划任务按模板与日期去重，按需记录按执行者与请求编号去重。
- [家庭操作](src/app/family-actions.ts) 调用 `family_invitation`、`join_family`、`change_member`。每户只保留一个待用邀请的摘要。明码只在签发时返回，失效或遗失后请重新签发。
- 修改数据结构时同步更新 [数据库类型](src/types/database.ts)、[权限测试](supabase/tests/001_rls.sql) 和 [项目约定](AGENTS.md) 中相关条目。[托管服务端](src/lib/handover/server.ts) 经专用服务端函数核验链接、接收浏览器、到期时间、撤销状态和授权范围。托管链接和浏览器随机值在数据库中都仅存摘要。部署时对入口路径及 Cookie 做日志脱敏，关闭页面和接口的共享缓存，使用 HTTPS。

## 验收

```sh
npx tsc --noEmit
npm run lint
npm run build
npm run test:unit
```

数据库测试和浏览器测试使用同一个已迁移的本机隔离库。需长期保留的本地数据库与凭据应放在当前用户的应用数据目录，避免系统临时目录清理导致预览失效。把 `PGHOST` 设为本机地址或套接字目录，通过 `PGPORT`、`PGUSER`、`PGDATABASE` 和按需设置的 `PGPASSWORD` 连接该库。测试连接需可切换数据库角色和清理临时账号。应用进程需配置本机测试项目的服务端密钥。向测试进程导出与应用相同的两个 `NEXT_PUBLIC_SUPABASE_*` 变量。测试环境启用邮箱自动确认。另一个终端启动应用，使用 `PAW_TEST_URL` 指向实际应用地址，默认是 `http://127.0.0.1:3000`。

```sh
npm run test:db
npx playwright install chromium webkit
npm run test:e2e
```

[第一阶段权限测试](supabase/tests/001_rls.sql)、[换缸事务测试](supabase/tests/002_pet_transfers.sql)、[猫犬品种测试](supabase/tests/003_pet_breed.sql)、[新伙伴种类测试](supabase/tests/004_companion_breeds.sql)、[每日照护](supabase/tests/005_daily_care.sql)、[家庭邀请](supabase/tests/006_family_invites.sql)、[托管权限](supabase/tests/007_handover.sql)、[成长档案](supabase/tests/008_pet_growth.sql)、[引导](supabase/tests/009_first_care.sql)、[账号](supabase/tests/010_accounts.sql)、[通知](supabase/tests/011_reminders.sql)和[表单重试与版本](supabase/tests/012_form_safety.sql)在事务中回滚。[并发测试](tests/concurrency.ts) 验证重试建档、并发添加常用模板、首档并发、并发建家、同一邀请码争用、加入家庭互斥、托管争用及多端重复提交。浏览器测试使用随机邮箱与独立渠道标识，旧版历史样例由本机测试库预置，其余操作使用用户会话，结束后清理测试数据。[维护版浏览器测试](tests/e2e/maintenance.spec.ts)覆盖重试、切换家庭、多人编辑、重连、停用后纠错和 320 像素宽的长任务表单。如需保存验收截图，可将 `PAW_E2E_DIR` 指向输出目录。

完整的找回密码用例需本机收件箱。在本机 Auth 和 Next.js 使用不同进程的环境中，先运行以下命令，再将同一个 `PET_TEST_INBOX` 路径导出给测试进程。

```sh
export PET_TEST_INBOX="$(mktemp -d)"
npx tsx tests/mailbox.ts
```

本机 Auth 进程设置 `GOTRUE_SMTP_HOST=127.0.0.1`、`GOTRUE_SMTP_PORT=56446`、`GOTRUE_SMTP_ADMIN_EMAIL=pet@example.com`、`GOTRUE_MAILER_TEMPLATES_RECOVERY=http://127.0.0.1:56447/recovery`。收件箱只监听回环地址，仅接收测试域的随机账号，读取后由测试删除短码。未配置目录时仅跳过邮件短码用例。推送测试要配置本地专用密钥，使用模拟订阅与 Chromium 的本机推送事件，不启动真实投递。

浏览器验收时先以新邮箱注册，建家后切换四栏并刷新，再从“我的”退出。重新登录同一账号应直接显示原家庭。第二个账号注册后可选择加入同一家庭。

## 宠物图鉴

- 图鉴按可选择的独立头像计数，合计 **832 款**。[猫犬目录](src/lib/pets/breed-data.ts)收录 624 款形象，其中犬 480 款、猫 144 款。含分型、地方称呼、混血和常见花色。各组织的分类口径有差异，数量按可选择的插画统计。每项有独立头像，32 项另有在档案列表中使用的全身动作图。插画由图像生成工具按角色特征和统一的儿童蜡笔画风制作。
- 犬种参考 [FCI 分组目录](https://www.fci.be/en/Nomenclature/)、[FCI 暂定目录](https://www.fci.be/en/nomenclature/provisoire.aspx)、[AKC](https://www.akc.org/press-center/articles-resources/facts-and-stats/breeds-year-recognized/)、[AKC 补充目录](https://www.akc.org/breeder-programs/foundation-stock-service-program/fss-breeds-broken-group/) 和 [UKC](https://www.ukcdogs.com/conformation-breed-standards)。猫种参考 [TICA](https://tica.org/ticas-breeds/browse-all-breeds/)、[CFA](https://cfa.org/breeds/)、[FIFe](https://fifeweb.org/cats/breeds/) 和 [WCF](https://wcf.de/pdf-en/WCF-EMS_EN.pdf)。中文显示名和检索别名由项目整理。
- [其他伙伴目录](src/lib/pets/companions.ts)新增 **208 款**，包含兔子 16、小宠 32、鸟类 32、水族 48、爬宠 32、两栖 16、虫宠 16、其他 16。含物种、常用称呼、花色和形态，使用便于养宠人查找的分组。名称可对照 [ARBA 兔种资料](https://arba.net/recognized-breeds/)、[Blue Cross 仓鼠资料](https://www.bluecross.org.uk/advice/hamster/hamster-care)、[Lafeber 鸟类目录](https://lafeber.com/pet-birds/types-of-birds/) 及 [FishBase 鱼类名称示例](https://www.fishbase.se/Fieldguide/FieldGuideSummary.php?c_code=156&genusname=Pygoplites&speciesname=diacanthus)。图鉴只用于建档与辨识，未穷尽所有种类，也不提供交易或饲养许可判断。
- 打开[图鉴](src/components/pets/breed-picker.tsx)时才加载搜索面板。长目录的名称和按钮全部可用，插画按滚动位置提前约两行加载，返回已选项时优先显示对应头像。照护页不会一次下载整套图鉴。
- 新增条目时保留旧中文名作为别名，以便原档案继续找到插画。将透明图片放入 `public/breeds/<编号>.webp`，其他伙伴目录第五列为浏览分组。猫犬若有额外全身图则设置猫犬目录第五列为 `true`，并提供 `<编号>-pose.webp`。新增汉字同时补入[拼音表](src/lib/pets/breed-pinyin.ts)。运行 `npm run test:unit` 核查图像可读性、重复文件、别名冲突及筛选。

## 插画与字体

- 登录、建家、照护、档案、约遛、我的和两幅品种搜索空状态使用[分层插画](src/components/motion/)。轻点角色或用键盘聚焦后按回车、空格可触发动作。原图加载后按需绘制，使用 `public/pet-motion.webp` 中的翅膀、音符、泡泡与爱心。画面离屏、页面进入后台时暂停。开启系统“减少动态效果”或加载失败时保留原图。
- 登录和注册页只根据密码框焦点和显示按钮状态切换遮眼表情，不读取输入内容。默认头像由 `src/lib/pets/model.ts` 映射到 `public/friends/` 或原有九宫格。用户上传的图片优先，空缸及照护图标使用 `public/pet-tasks.webp` 与 `public/friends/`。
- 跑步的落脚、收腿和身体重心共用[动作节奏](src/components/motion/timing.ts)，托举的字母与红鸟共用落点。呼吸、叼被角、照镜子、纸箱、瓢虫按各自支点拆分。连点最多保留一次待执行动作。选种、档案详情、模板勾选及底栏切换支持触摸反馈。
- 标题用[资源圆体简体中文 Heavy v0.990](https://github.com/CyanoHao/Resource-Han-Rounded/releases/tag/v0.990) 的本地 WOFF2 子集，许可和署名在 `src/app/fonts/OFL.txt`。子集缺字及用户输入的名字、备注回退到系统字体。
