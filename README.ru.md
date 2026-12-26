# figma-sync

**Заставляет ИИ-агента доказать, что интерфейс совпадает с Figma, — числами, а не словами «выглядит похоже».**

`figma-sync` — скилл для агентов (Claude Code, Codex, Antigravity и любых, кто понимает `SKILL.md`) и небольшой
набор скриптов на Node.js без внешних зависимостей для двусторонней работы с Figma на архитектуре **AMOT**
(`Atom → Molecule → Organism → Template → Screen`):

- **Figma → код.** Пакетная выгрузка `figma-spec/` (`figma_export_tokens.js` + `figma_export_spec_suite.js`),
  проверка полноты (`validate_figma_spec.mjs`), строгая сверка 1-в-1 (`reconcile_figma_code.mjs`: 100% токенов,
  иконок, AMOT-компонентов и экранов) и Playwright-гейт (`compare_figma_css.mjs` с `--check-token-binding`,
  проверкой геометрии, `contentSlots` и склейкой `side-by-side`).
- **Код / продукт → Figma.** Правила 4-страничной дизайн-системы (включая `04 · Templates` и `DS / Scrollbar`),
  упаковка `pack-core-maxrects.js`, линтер `amo-linter.js` **v5** (21 проверка, включая достижимость прототипа)
  и справочник граблей Figma Plugin API.

> Проверки чистоты AMOT/AMO-слоёв и CSS-токенов в самом коде вынесены в парный репозиторий
> [`mylscompany/amo-architecture`](https://github.com/mylscompany/amo-architecture).

## Быстрый старт

Состав, требования и подключение в CI описаны в [README.md](README.md). Формат выгрузки —
[docs/figma-spec-format.md](docs/figma-spec-format.md).

```powershell
npm test                 # тесты скилла, без сети и браузера
npm run install-skill    # установка в ~/.agents/skills/figma-sync и ~/.claude/skills/figma-sync
node scripts/validate_figma_spec.mjs --spec-dir examples/figma-spec --require-parity-map
```

## Лицензия

[MIT](LICENSE)
