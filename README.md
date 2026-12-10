<h1 align="center">
Icônes
</h1>

<p align="center">Icon Explorer with <b>Instant</b> searching, powered by <a href="https://github.com/iconify/iconify" target="_blank">Iconify</a> </p>

<p align="center">
<a href="https://icones.js.org">Go to App</a>
</p>

![Icônes collections explorer](./screenshots/1.png)
![Icônes search and multi-select filters](./screenshots/2.png)
![Icônes draw-to-search](./screenshots/3.png)
![Icônes icon details and similar icons](./screenshots/4.png)
![Icônes bag and export](./screenshots/5.png)

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/antfu/static/sponsors.svg">
    <img src='https://cdn.jsdelivr.net/gh/antfu/static/sponsors.svg' alt='Sponsors'/>
  </a>
</p>

### Features

- **Instant Fuzzy & Semantic Searching** _- all done locally across all collections, favorited sets, or a single set!_
  - _Supports the [fzf syntax](https://github.com/junegunn/fzf#search-syntax): `'exact`, `^prefix`, `suffix$`, `!exclude` and `a | b` (click `?` next to the search box)_
  - _Includes local synonym prediction powered by [gpu-icons-search](https://github.com/antfu/gpu-icons-search)_
- **Draw-to-Search & Similar Icons** _- sketch an icon on the canvas to find visual matches locally, or discover visually similar icons from the icon detail panel_
  - _Powered by [sketch-svg-match](https://github.com/antfu/sketch-svg-match)_
  - _Shareable sketch URLs via `?draw=`_
- **The Bag** _- multi-select icons (with `Shift+click`) and export them as an icon font, SVG sprite, or SVGs/components zip_
  - _Share a bag with a link (`/bag#...`)_
  - _[svg-packer](https://github.com/antfu/svg-packer) was born from this XD_
- **Copy & Download in Any Format** _- copy with syntax-highlighted snippet preview or download as SVG, SVG Symbol, PNG, Data URL, UnoCSS, Unplugin Icons, and components for Vue, React, Svelte, Solid, Qwik, Astro, and React Native_
  - _Customize preview color, copy with color, and switch name casing_
- **Category & Variant Filters** _- filter by categories and variants (`Line`, `Filled`, `Duotone`, `Color`, `Pixel`, `Animated`) with `Shift+click` multi-select_
- **Collection Bookmarks & Offline PWA** _- favorite collections (auto-cached in browser for offline use), browse recent icons, adjust icon size, and dock or float the icon detail panel_
- **AI Agent Ready** _- URL-driven state, static `/llms.txt` & `/collections.json`, and browser [WebMCP](https://webmachinelearning.github.io/webmcp/) tools_
- **Mobile friendly**
- Built with [Vite](https://github.com/vitejs/vite) and Vue 3
  - If you like how it's built - try [🏕 Vitesse](https://github.com/antfu-collective/vitesse), an opinionated starter template made from Icônes

### Community

- [VS Code Extension](https://github.com/afzalsayed96/vscode-icones) by [@afzalsayed96](https://github.com/afzalsayed96)

## License

MIT - Anthony Fu 2020
