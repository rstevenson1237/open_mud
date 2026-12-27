# Open Mud

A text world that runs in your browser, where almost everything is content that people can write. So far it has the void, four small regions of different genres joined by portals, people who talk, remember, keep a schedule and stand their ground, a home of your own to build in, and a world that saves itself.

## Play alone

```sh
npm install
npm run dev
```

Open the address it prints. You arrive in the void as a ghost, who can look and travel but not touch or speak. Type `create character "Robin"` to take part, then `go emberfall`. In the square, try `talk marta` and `ask marta about="the old cellar"`. `help` lists every command.

**Plain English:** you can also type `pick up the lantern and go north` or `ask Marta about the cellar`. The game shows the strict command it understood in brackets, so you can learn as you play. When a sentence could mean several things, it asks which. It asks for a yes before it deletes, undoes or publishes anything, or when it is unsure what you mean to give away. It runs in your browser and uses no AI service.

**Contests:** `attack bram` starts a fight, `argue bram` an argument and `outwit moth` a contest of wits. They share one set of rules. Moves resolve together on a steady beat, every 6 seconds unless the region says otherwise, so fast typing gives no advantage. You repeat your last move until you choose another. `defend`, `concede` and simply walking away all work.

**Skills:** `stats` shows your nine stats and your skills, which improve when you use them and the outcome was in doubt. In the void, a new character can share out points with `stats physical.power=60 social.power=20`.

**Exploring and making:** `search` looks for hidden things, `map` lists where you have been, and `recipes` and `craft` make things. Searching and crafting also wait for the beat.

**Portals:** a mirror in Emberfall's library leads to Candle Station, a space opera region, and back. Each region decides what your belongings become there. A lantern turns into a glow rod and is a lantern again when you return. What a region refuses waits for you where you came from. Skills count for similar ones, so practice with swords helps with shock batons. Going through the void instead leaves your belongings behind, safely.

**More worlds:** Rainmarket is a noir mystery, where a pawnbroker is dead and the police would like it to be a robbery. Take the odd lift from Candle Station's concourse. Vesper House is gothic horror, where every clock has stopped and somebody walks at night. Board the black barge at Emberfall's river steps. Both can also be reached from the void, and both have several ways to an ending.

**Routines:** save a response, and it answers for you on the next beat.

| Type | To |
| --- | --- |
| `routine greet { when enter; do "say Hello, {actor.name}!" }` | Greet whoever arrives |
| `routine careful { when round; needs "self.health < 10"; do "concede" }` | Decide your move when you have not typed one |
| `routine`, `routine greet off`, `routine greet remove` | List, switch off or remove routines |

A routine can answer `enter`, `leave`, `hear`, `give`, `conflict`, `harm` and `round`. It does only what you could type yourself, and what one routine does never sets off another.

Your world is saved in your browser after each command. Browsers can clear saved data, so use **Back up** now and then.

## Play together

```sh
npm install
npm start
```

This builds the site and runs a server for one shared world at `http://localhost:8787`. The first time, it prints a code. Open the address, choose **Create an account** and use the code to become the administrator. Each person needs an account of their own. To invite somebody, choose **Account**, then **Make an invitation**, and send them the code.

People cannot bring characters from their solo worlds, because the owner of a solo world can give them anything. Regions do come across: `export` in the solo world, then `import` on the server.

| Setting | Meaning | Without it |
| --- | --- | --- |
| `OPEN_MUD_ADDRESS` | Where players find the site, such as `https://mud.example.org` | `http://localhost:8787` |
| `OPEN_MUD_FOLDER` | Where the world, accounts and backups are kept | `world` |
| `OPEN_MUD_PROXY=yes` | A proxy in front of the server gives each visitor's address | Off |
| `PORT`, `HOST` | What the server listens on | `8787`, and this computer only |

**Letting others in:** the server speaks plain HTTP, and only to its own computer. To open it to others, put a proxy that provides HTTPS in front of it, such as [Caddy](https://caddyserver.com), and set `OPEN_MUD_ADDRESS`. The server refuses an address without HTTPS, because others on the network could read people's passwords. Set `OPEN_MUD_PROXY` only when a proxy is there, or visitors could pretend to come from anywhere.

**Looking after it:** `npm run accounts` lists accounts, resets a password, or closes an account, also while the server runs. The folder holds private data, so do not share it.

**Backups:** a copy of everything goes into `world/backups` the first time the server starts on a day, and each day while it runs. The last seven are kept. To go back to one, stop the server and type `npm run restore` for a list, then `npm run restore` with a name from it. The backup is checked first, and the world it replaces is kept in the same folder. Afterwards everyone has to log in again. Penalties and closed accounts from after the backup are gone, so make them again if they still matter.

## Stay safe

Every player can do these, in any region and in the void. They cover every character that the other person plays, and that person is not told.

| Type | To |
| --- | --- |
| `mute "Wren"` | Stop reading what they say. `mute` alone lists who you have muted and blocked. |
| `block "Wren"` | Keep them away. Neither of you sees or hears the other, and they cannot enter your home or any region of yours. |
| `report "Wren" about="what happened"` | Tell the administrator. Leave out the name to report something else. |
| `appeal I was not there` | Ask the administrator to change a decision about you |

`look` at somebody offers the first three as links. A report takes along what you saw other players say and do, and what you said yourself, in the last half hour, up to 40 lines. Only the administrator can read it. Those lines are deleted 90 days after the report is closed, when the administrator next logs in. Backups can hold them for a week longer.

The administrator reads everyone's reports, including any about themselves, and cannot be hidden from. They can use:

| Type | To |
| --- | --- |
| `reports`, `reports 1` | List what is waiting, or read one with what the game knows about the people in it |
| `resolve 1 note="Thank you."` | Close it. Whoever made it is told, with your note. |
| `warn "Wren" about="Please stop shouting."` | Send a warning |
| `silence "Wren" "2h" about="Insults"` | Stop them from speaking. Leave out the time to mean until you change it. |
| `suspend "Wren" "3d" about="Threats"` | Stop them from playing. They can still appeal. |
| `reinstate "Wren"` | End either |
| `log` | List what you have done |

To shut out a whole account, use `npm run accounts close`. `npm run accounts list` shows who plays which character.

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

`npm run check` finds mistakes and names the file and line. The game understands `pack`, `region`, `location`, `item`, `character`, `scene`, `skill`, `recipe` and `style` so far. A file is named after its pack. A pack holds one region, or a library of rules that regions share. `classic-fantasy.md`, `space-opera.md`, `noir-mystery.md` and `gothic-horror.md` are libraries, which your own regions can use. Skills in different libraries match when they share a `family`.

## Make things react

A trigger says when something happens and what follows. Regions, locations, exits, items and characters can all have them. `when` reacts afterwards, and `before` can stop the action.

```kdl
character old-marta {
  name "Old Marta"
  description "She sells wicks, wax and opinions."
  in market-square
  when time at=20 { move self to=lamplighters-row }
  when hear match="cellar" needs="not actor.memory.trusted" {
    emote "pretends not to hear."
  }
  when give item=brass-key {
    say "Thank you, {actor.name}."
    set actor.memory.trusted #true
    after "3s" { reveal exit=market-square.cellar to=actor }
  }
}
```

| Part | Choices |
| --- | --- |
| Events | `enter`, `leave`, `look`, `hear`, `talk`, `take`, `drop`, `give`, `use`, `craft`, `conflict`, `harm`, `defeat`, `victory`, `tick every="10m"`, `time at=20`, `signal name=…`. An exit has only `use`. |
| Limits on when | `needs="…"`, `chance=25`, `once=actor`, `once=ever`, and `match=`, `item=`, `on=`, `exit=` or `kind=` where they fit |
| Actions | `say`, `emote`, `describe`, `stop`, `move`, `create`, `remove`, `set`, `add`, `reveal`, `signal`, `scene`, `roll`, `harm`, `heal`, `conflict`, `if` and `else`, `each visitor`, `after` |
| Conditions | `actor.memory.x`, `self.memory.x`, `region.memory.x`, `actor.skill.x`, `actor.stat.physical.power`, `actor.health`, `actor.has(item)`, `here(character)`, `time.hour`, `time.part`, `actor.name`, with `and`, `or`, `not`, brackets and comparisons. Put text in single quotes. |

A `scene` is a conversation that a character offers, with a topic, conditions and choices. `packs/emberfall.md` has examples of everything.

In the KDL, start a new line or add `;` before `else`.

**Time:** a day in the world lasts two real hours. A region sleeps while nobody is in it, and each timer catches up once when somebody arrives. Administrators can test with `time 20`, `time stop`, `time start` and `wait "10m"`, and fix every roll with `dice 30`.

**Rules:** a character takes part in contests only if it has `contests physical mental social`, or some of them. It can have `stats physical=50` and `skills swords=40`. A location can hide a `discovery`. A region can set `tick "4s"`, and `setback` for where the beaten wake up.

**Portals:** an exit can lead to another region, such as `exit mirror to=candle-station:observation-deck`. The place it leads to needs an exit back, or visitors arrive at the region's entrance instead. A region says how it receives visitors:

```kdl
region emberfall {
  name "Emberfall"
  description "A river town of lamp makers."
  entrance gatehouse
  arrival {
    stats max=70
    skills max=60
    convert tag=light to=tin-lantern
    refuse tag=wax
  }
}
```

The first `convert` or `refuse` that fits an item decides. `refuse` alone refuses everything else, and without it, other items come as they are. `skills ignore` starts every visitor untrained.

**Mistakes:** `trace` shows which triggers ran, which did not, and why. A trigger that never ends is stopped and everything it did is undone. After three failures it is switched off until you publish the region again.

## Find your way around

| Folder | Holds |
| --- | --- |
| `packs/` | The world's content, and the template for new homes |
| `src/engine/` | The game. It never touches the screen, network or disk. |
| `src/browser/` | The site, and the solo world that runs in a Web Worker |
| `src/server/` | The server for playing together: accounts, connections, and one SQLite database |
| `tests/` | Tests, including recorded sessions that every host must repeat exactly |

Commands are listed in `src/engine/command.ts`, and what people say for them in `src/engine/phrases.ts`. When the game misunderstands a sentence, add it to `tests/english/sentences.txt` first, then to the phrases.

## Test

| Command | Checks |
| --- | --- |
| `npm test` | The engine, content, saving and the server |
| `npm run test:browser` | The built site and the server in Chromium, Firefox and WebKit. Run `npx playwright install` once first. |
| `npm run typecheck` | Types |

`npm run soak` lets 50 simulated people play on a real server for two minutes while it is killed and restarted, then checks that every item is in exactly one place. `npm run soak 60` does it for an hour.

If you change a message on purpose, `npx vitest run -u` records the sessions again.

## Licences

Code is under the [MIT licence](LICENSE). Content in `packs/` is under [Creative Commons Attribution 4.0](packs/LICENSE). The fonts keep their own SIL Open Font Licence.
