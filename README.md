# Open Mud

A text world that runs in your browser, where almost everything is content that people can write. So far it has the void, one small region to explore, a home of your own to build in, and a world that saves itself.

## Play

```sh
npm install
npm run dev
```

Open the address it prints. You arrive in the void as a ghost, who can look and travel but not touch or speak. Type `create character "Robin"` to take part, then `go emberfall`. `help` lists every command.

Your world is saved in your browser after each command. Browsers can clear saved data, so use **Back up** now and then.

## Build

`home` takes you to a private place where you can build. Your changes collect in a draft, and nobody sees them until you publish.

| Type | To |
| --- | --- |
| `dig north garden` | Make a new location, with exits both ways |
| `create item bench { name "Old Bench" }` | Make an item where you are |
| `change garden { name "The Garden" }` | Change fields. `#null` removes one, as in `tags #null`. |
| `edit garden`, `edit file` | Open one thing, or the whole region, in the editor |
| `check`, `changes`, `publish`, `discard` | Find mistakes, compare, make the draft live, or drop it |
| `undo`, `history` | Go back to an earlier version |
| `export`, `import` | Save the region as a file, or read one into a draft |

In the solo world you are the administrator, so you can also build in every region and `create region mill-town`. Commands can run over several lines: press Shift and Enter for a new one.

## Write content in files

Content is [KDL](https://kdl.dev) inside the Markdown files in `packs/`. Text outside the `kdl` blocks is notes for authors.

```kdl
location old-mill {
  name "The Old Mill"
  description "The wheel still turns, but [nothing is ground here]{.stone}."
  exit east to=market-square
}
```

`npm run check` finds mistakes and names the file and line. The game understands `pack`, `region`, `location`, `item` and `style` so far. A file is named after its pack.

## Find your way around

| Folder | Holds |
| --- | --- |
| `packs/` | The world's content, and the template for new homes |
| `src/engine/` | The game. It never touches the screen, network or disk. |
| `src/browser/` | The site, and the solo world that runs in a Web Worker |
| `src/server/` | A small in-memory server for testing with several people |
| `tests/` | Tests, including recorded sessions that every host must repeat exactly |

## Test

| Command | Checks |
| --- | --- |
| `npm test` | The engine, content, saving and the test server |
| `npm run test:browser` | The built site in Chromium, Firefox and WebKit. Run `npx playwright install` once first. |
| `npm run typecheck` | Types |

To try several people at once, run `npm run server` beside `npm run dev`, and add `?server=8787` to the address in each window. That server forgets everything when it stops.

If you change a message on purpose, `npx vitest run -u` records the sessions again.

## Licences

Code is under the [MIT licence](LICENSE). Content in `packs/` is under [Creative Commons Attribution 4.0](packs/LICENSE). The fonts keep their own SIL Open Font Licence.
