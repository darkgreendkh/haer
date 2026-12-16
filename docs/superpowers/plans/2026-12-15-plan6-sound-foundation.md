# 计划 6a · 声音底座（Plan 6a: Sound Foundation）

**Spec:** `docs/superpowers/specs/2026-12-15-sound-foundation-design.md`

**范围说明：** 原“计划 6 打磨”拆成多个包，本计划是第一包：音频引擎、柔和音量、六个场景的环境声。互动声、脚步声是下一包；计划 1–5 留下的其它打磨事项不在本包。

**执行约定：** 分支 `feat/plan6-sound-foundation`，从 `main` 切出。每个任务提交后推送到 `origin`。合并进 `main` 由用户决定。提交信息结尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## 任务

1. **测试替身**：`tests/helpers/fakeAudio.ts`：可推进时间的假 AudioContext；AudioParam 记录并能求某时刻的值（setValueAtTime / linearRamp / setTarget / cancel）；节点记录连接。
2. **引擎**：`config.ts` 加 `AUDIO`；`src/audio/AudioEngine.ts`。测试：解锁只建一次上下文并淡入；隐藏淡出、显示淡回；暂停压低；四路总线电平。
3. **工具与声层**：`kit.ts`（噪声生成、可循环、缓存）、`layers.ts`（NoiseBed、Scatter、SampleLoop）、`voices.ts`。测试：噪声首尾衔接、统计范围；Scatter 在固定随机数下的触发次数与前瞻；SampleLoop 解码失败不抛出。
4. **导演**：`AmbienceDirector.ts`；`GameScene.createAmbience?`；`SceneManager` 的 `onLeave`。测试：解锁前不建声层；淡入；切换后旧声层淡出并在淡完后释放；同场景重入保留；无声场景安静。
5. **六个场景的 `sound.ts`** 并接到各场景类。测试：每个都能建、跑若干帧、释放；状态驱动（温室变闷、风力变响、火势变密、阵风范围、海浪周期）。
6. **接入 main**：解锁、暂停、离开/进入/过门；`?debug=1` 的 `__audio`。
7. **验证**：`npm test`、`npm run build`；浏览器里逐个场景检查上下文在运行、电平非静音且无削波、过门交叉淡化、切标签页淡出。

## 计划 6b · 互动声与脚步声（同一分支）

- `src/audio/sfxLibrary.ts`：约 45 个合成互动音效（`SFX`），按提示文字查表的 `PROMPT_SOUNDS`（每个提示都要列出，测试扫描源码检查；无声的写 null），以及按地面材质的 `footstep()`。
- `src/audio/SfxPlayer.ts`（`Sfx`）：播放到 sfx 总线；物件可用 `Interactable.sound` 覆盖查表结果。
- `src/audio/cue.ts`：场景在事件发生那一刻要声音（石子落水 `plop`、水漂每一跳 `skip`），不必知道音频引擎。
- `src/audio/Footsteps.ts`：按速度定步频（走约 1.9 步/秒、跑约 2.6 步/秒），落地一记重步；站着、在空中、瞬移都不出声；速度做 0.12 秒平滑。
- 各场景 `surfaceAt(p)`：草原草地（城堡门廊和台阶上为木头）、城堡内木地板、海边石板、星空湖泥土（栈桥上为木头）、雨中花园碎石路 / 草地 / 水洼 / 温室石地、雪山雪地。
- `InteractionSystem` 新增使用后的回调；`?debug=1` 的 `__interact` 也会出声，便于验证。
