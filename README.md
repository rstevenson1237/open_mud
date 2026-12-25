# Open Mud

A text world that runs in your browser, where almost everything is content that people can write. This is the first stage: the void, one small region to explore, and a world that saves itself.

## Play

```sh
npm install
npm run dev
```

Open the address it prints. You arrive in the void as a ghost, who can look and travel but not touch or speak. Type `create character "Robin"` to take part, then `go emberfall`. `help` lists every command.

Your world is saved in your browser after each command. Browsers can clear saved data, so use **Back up** now and then.

## Write content

Content is [KDL](https://kdl.dev) inside the Markdown files in `packs/`. Text outside the `kdl` blocks is notes for authors.

```kdl
location old-mill {
  name "The Old Mill"
  description "The wheel still turns, but [nothing is ground here]{.stone}."
  exit east to=market-square
}
```

`npm run check` finds mistakes and names the file and line. This stage understands `pack`, `region`, `location`, `item` and `style`.

## Find your way around

| Folder | Holds |
| --- | --- |
| `packs/` | The world's content |
| `src/engine/` | The game. It never touches the screen, network or disk. |
| `src/browser/` | The site, and the solo world that runs in a Web Worker |
| `src/server/` | A small in-memory server for testing with several people |
| `tests/` | Tests, including a recorded session that every host must repeat exactly |

## Test

| Command | Checks |
| --- | --- |
| `npm test` | The engine, content, saving and the test server |
| `npm run test:browser` | The built site in Chromium, Firefox and WebKit. Run `npx playwright install` once first. |
| `npm run typecheck` | Types |

To try several people at once, run `npm run server` beside `npm run dev`, and add `?server=8787` to the address in each window. That server forgets everything when it stops.

If you change a message on purpose, `npx vitest run -u` records the session again.

## Licences

Code is under the [MIT licence](LICENSE). Content in `packs/` is under [Creative Commons Attribution 4.0](packs/LICENSE). The fonts keep their own SIL Open Font Licence.
