# Emberfall

A small river town that makes its living from lamps. It is the first region,
and shows what content can do.

The cellar is hidden from the exit list. The fountain and the ledger both hint
at it. Old Marta will show the way to anyone who asks and has either read the
ledger or earned the warden's token.

The brass key by the river can go one of two ways: back to the warden, who
trusts whoever returns it, or into the strongbox in the cellar.

Warden Hale also wants proof of who moves lamp oil by night. The tally can be
won from Bram in a fight or an argument, or found by searching the landing.

A black barge at the river steps crosses to Vesper House, a gothic horror region.

A mirror in the library leads to Candle Station, which belongs to another genre.
Machines that come back through it turn into something the town can live with.

```kdl
pack emberfall version="0.5.0" format=1 {
  uses classic-fantasy
}

region emberfall {
  name "Emberfall"
  genre fantasy
  visibility public
  entrance gatehouse
  setback watchtower
  description "A river town of lamp makers, where the streets are never quite dark."
  arrival {
    convert tag=light to=tin-lantern
    convert tag=machine to=curious-trinket
  }
}
```

## Styles

```kdl
style stone {
  color slate
  font carved
  spacing wide
}

style flame {
  color orange
  effect glow
}

style ink {
  color teal
  font handwritten
}

style notice {
  font printed
}
```

## Around the square

```kdl
location gatehouse {
  name "The Gatehouse"
  description """
    Two squat towers hold up a gate that nobody has closed in years. Ivy has grown through the hinges. Over the arch someone has carved [EMBERFALL]{.stone}, and under it, smaller, [mind the step]{.stone}.
    """
  exit north to=market-square
  exit void to=void
}

location market-square {
  name "Market Square"
  description """
    Stalls crowd the [old fountain](cmd:"look fountain"), selling wicks, wax and hot chestnuts. [Lamps]{.flame} hang from every awning, lit even at noon. A [notice board](cmd:"look board") leans by the north road.
    """
  exit south to=gatehouse
  exit north to=lamplighters-row
  exit east to=river-steps
  exit west to=old-library
  exit cellar to=smugglers-cellar hidden=#true
  when signal name=lamps-lit {
    describe "One by one the [lamps]{.flame} flare up, and the square turns gold."
  }
  when signal name=lamps-out {
    describe "The lamps go out. Shutters bang open all round the square."
  }
}

item fountain {
  name "Old Fountain"
  alias fountain water
  tags stone water
  fixed
  description """
    Water slides over a worn stone fish. Behind the basin, a draught comes from a low door that must lead to a *cellar*.
    """
  in market-square
}

item notice-board {
  name "Notice Board"
  alias board notices
  tags wood
  fixed
  description """
    [LOST: one brass key. Smells of fish. Return to the watchtower.]{.notice} Below it, in another hand: [It is not lost. I know exactly where the river put it.]{.ink}
    """
  in market-square
}

location lamplighters-row {
  name "Lamplighters' Row"
  description """
    Narrow workshops lean together over the lane. Through each window you can see somebody bent over glass, and [small careful fires]{.flame}.
    """
  exit south to=market-square
  exit up to=watchtower
}

item rusty-lantern {
  name "Rusty Lantern"
  alias lamp lantern
  tags light metal
  description "It has been dropped at least once by everyone who has owned it. The glass is still good."
  when use {
    if "self.memory.lit" {
      set self.memory.lit #null
      describe "The lantern gutters and goes dark."
    }
    else {
      set self.memory.lit #true
      describe "The lantern catches with a [small steady flame]{.flame}."
    }
  }
  in lamplighters-row
}

location watchtower {
  name "The Watchtower"
  description """
    The whole town fits under your hand from up here. The river bends round it like an arm. At dusk the lamps come on *street by street*.
    """
  exit down to=lamplighters-row
}

location old-library {
  name "The Old Library"
  description """
    The shelves go up further than the ladders do. Dust hangs in the light, and nobody has whispered in here for so long that the quiet has become a rule. Between two shelves stands a tall [mirror](cmd:"look mirror").
    """
  exit east to=market-square
  exit mirror to=candle-station:observation-deck
}

item tall-mirror {
  name "Tall Mirror"
  alias mirror glass
  tags wood glass
  fixed
  description """
    The frame is carved with lamps. It reflects a dome of black glass, and a red star where the ceiling should be. To step through, [go mirror](cmd:"go mirror").
    """
  in old-library
}

item tin-lantern {
  name "Tin Lantern"
  alias lamp lantern
  tags light metal
  description "Plain, bright and well made. The flame inside does not flicker, and that is a little odd."
}

item curious-trinket {
  name "Curious Trinket"
  alias trinket
  tags metal
  description "Brass, or something like it. It hums if you hold it to your ear, and nobody in town can say why."
}

item ledger {
  name "Harbour Ledger"
  alias ledger book
  tags paper
  description """
    Columns of dull cargo, until the last page: [Twelve crates of lamp oil, moved by night. Behind the fountain. Ask nobody.]{.ink}
    """
  when look {
    set actor.memory.read-ledger #true
  }
  in old-library
}
```

## By the river

```kdl
location river-steps {
  name "The River Steps"
  description """
    Green steps go down into slow brown water. Barges knock against the posts. The town's noise stops at the top step. A black [barge](cmd:"look barge") lies at the last post, with nobody aboard.
    """
  exit west to=market-square
  exit barge to=vesper-house:black-landing
}

item black-barge {
  name "Black Barge"
  alias barge boat
  tags wood
  fixed
  description """
    The bargemen moor three posts away from it. The seat is dry, although it rained this morning. To step aboard, [go barge](cmd:"go barge").
    """
  in river-steps
}

item brass-key {
  name "Brass Key"
  alias key
  tags metal
  description "It smells strongly of fish."
  in river-steps
}

location smugglers-cellar {
  name "The Smugglers' Cellar"
  description """
    Low arches, wet sand, and [twelve crates]{.stone} stacked with more care than honest people take. A lamp burns here, so somebody means to come back.
    """
  exit up to=market-square
  exit east to=smugglers-landing
}

location smugglers-landing {
  name "The Smugglers' Landing"
  description """
    A plank jetty under the town, with black water moving below it. A crate serves as a desk. The planks have been lifted and laid again, more than once.
    """
  exit west to=smugglers-cellar
  discovery loose-plank skill=searching difficulty=35 {
    describe "One plank lifts too easily. Underneath, wrapped in oilcloth, is a notebook." to=actor
    if "not actor.has(oil-tally)" { create oil-tally in=actor }
  }
}

item oil-tally {
  name "Oil Tally"
  alias tally notebook
  tags paper
  description "Dates, crates and initials, in a careful hand. Every third line is signed [B]{.ink}. The warden will want this."
}

item strongbox {
  name "Strongbox"
  alias box chest
  tags metal
  fixed
  description "An iron box the size of a loaf. The lock is brass, and smells faintly of fish."
  when enter once=actor {
    describe "Something metal glints between two crates: a [strongbox](cmd:\"look strongbox\")." to=actor
  }
  when use item=brass-key {
    if "region.memory.box-open" {
      describe "The box is open, and empty." to=actor
    }
    else {
      set region.memory.box-open #true
      describe "The lock turns as if it had been waiting. Inside, wrapped in oilcloth, is a wax seal."
      create smugglers-seal in=actor
    }
  }
  in smugglers-cellar
}

item smugglers-seal {
  name "Smugglers' Seal"
  alias seal
  tags wax
  description "A fish with a lamp in its mouth. Somebody in town will know whose it is, and will wish you did not."
}
```

## Making things

```kdl
item workbench {
  name "Workbench"
  alias bench
  tags wood workbench
  fixed
  description "Scarred, waxed and scorched, and free for anyone to use. Type [recipes](cmd:\"recipes\") to see what you could make."
  in lamplighters-row
}

item wick-bundle {
  name "Bundle of Wicks"
  alias wicks wick
  tags cotton
  description "Plaited cotton, cut long."
  in lamplighters-row
}

item wax-lump {
  name "Lump of Wax"
  alias wax
  tags wax
  description "It still smells of the hive."
}

item candle {
  name "Candle"
  tags light wax
  description "It leans a little."
}

item bright-lantern {
  name "Bright Lantern"
  alias lamp lantern
  tags light metal
  description "The same old frame, with a flame that has nothing to apologise for."
}

recipe candle-making {
  name "Candle"
  skill tinkering difficulty=20
  needs wax-lump
  station tag=workbench
  makes candle
}

recipe bright-lantern-recipe {
  name "Bright Lantern"
  skill tinkering difficulty=35
  needs rusty-lantern
  needs wick-bundle
  station tag=workbench
  makes bright-lantern
  open
}
```

## People

The town keeps the world's clock: 24 hours pass in two real ones. Marta packs
up at 20 and opens at 8. Tobin lights the lamps at 18 and puts them out at 6.

```kdl
character old-marta {
  name "Old Marta"
  alias marta merchant
  tags human merchant
  description "She sells wicks, wax and opinions. Her eyes never stop moving, and neither do her hands."
  in market-square
  when time at=8 { move self to=market-square }
  when time at=20 { move self to=lamplighters-row }
  when tick every="10m" { emote "rearranges her jars." }
  when enter once=actor {
    after "3s" { say "New face. Mind the fountain." }
  }
  when talk {
    if "actor.memory.marta-trusts" { say "{actor.name}. Quietly, now." }
    else { say "Wicks, wax or gossip? Only the gossip is free." }
  }
  when hear match="cellar, smugglers" {
    emote "pretends not to hear, a little too well."
  }
  when give item=smugglers-seal {
    emote "closes her hand over the seal before anyone else can see it."
    say "Then you never found it, and I never lost it."
    set actor.memory.marta-owes #true
  }
}

scene lamp-talk {
  with old-marta
  topic "the lamps"
  do {
    say "Tobin lights them at six in the evening and snuffs them at six in the morning. You could set a clock by him, if anyone here owned one."
  }
}

scene wax-talk {
  with old-marta
  topic "a lump of wax"
  needs "not actor.has(wax-lump)"
  do {
    say "Take one from the broken end of the box. The workbench is up the lane."
    create wax-lump in=actor
  }
}

scene cellar-talk {
  with old-marta
  topic "the old cellar"
  needs "not actor.memory.marta-trusts"
  do {
    say "What cellar?"
  }
  choice "Mention the last page of the ledger" needs="actor.memory.read-ledger" {
    say "Then you read more than is good for you. Behind the fountain. The door sticks."
    set actor.memory.marta-trusts #true
    reveal exit=market-square.cellar to=actor
  }
  choice "Show her the warden's token" needs="actor.has(wardens-token)" {
    say "Hale trusts you? Hm. Behind the fountain, then. You did not hear it from me."
    set actor.memory.marta-trusts #true
    reveal exit=market-square.cellar to=actor
  }
  choice "Let it go" {
    say "Wise."
  }
}

character tobin {
  name "Tobin"
  alias lamplighter
  tags human
  description "A long man with a longer pole. There is soot in every line of his face, including the ones from smiling."
  in lamplighters-row
  when time at=18 {
    move self to=market-square
    signal lamps-lit
  }
  when time at=19 { move self to=lamplighters-row }
  when time at=6 { signal lamps-out }
  when talk {
    if "time.hour >= 18 or time.hour < 6" { say "All lit. Now I can sit down." }
    else { say "Not dusk yet. Come to the square at six, it is worth seeing." }
  }
}

character warden-hale {
  name "Warden Hale"
  alias hale warden
  tags human guard
  description "The warden's coat has twelve pockets. By the look of it, all twelve have been searched today."
  in watchtower
  when talk {
    if "actor.memory.returned-key" { say "Quiet watch, thanks to you." }
    else { say "You have not seen a key, have you? Brass. It may smell of fish." }
  }
  when give item=brass-key {
    say "The river had it? Of course it did. Here, {actor.name}. Show this, and people will tell you things."
    set actor.memory.returned-key #true
    create wardens-token in=actor
  }
  when give item=oil-tally {
    if "actor.memory.oil-solved" { say "Another copy? They are tidier than I thought." }
    else {
      say "Bram. Well, well. The town owes you a light, {actor.name}."
      set actor.memory.oil-solved #true
      create wardens-lamp in=actor
    }
  }
}

scene oil-talk {
  with warden-hale
  topic "the missing oil"
  needs "not actor.memory.oil-solved"
  do {
    say "Lamp oil leaves this town by night, and nobody saw it go. Somebody will have written it down. Somebody always does. Bring me that, and I will not ask how you got it."
  }
}

item wardens-lamp {
  name "Warden's Lamp"
  alias lamp
  tags light metal
  description "Your name is scratched on the base, below eleven others."
}

character bram {
  name "Bram"
  tags human smuggler
  description "He is built like the crates he carries, and just as talkative. A notebook sticks out of his coat."
  in smugglers-landing
  stats physical=40 social=35 social.resistance=30
  skills brawling=25 persuasion=25
  contests physical social
  when enter once=actor {
    say "Wrong door, friend."
  }
  when talk {
    say "I carry things. I do not talk about things."
  }
  when hear match="oil, tally, notebook" {
    emote "pushes the notebook deeper into his coat."
  }
  when conflict kind=physical { say "Suit yourself." }
  when defeat kind=physical {
    say "Enough! Take the cursed book."
    if "not actor.has(oil-tally)" { create oil-tally in=actor }
  }
  when defeat kind=social {
    say "All right, all right. I only ever carried it. Here, the tally. Leave my name out."
    if "not actor.has(oil-tally)" { create oil-tally in=actor }
  }
  when victory { say "Off you go, then." }
}

item wardens-token {
  name "Warden's Token"
  alias token
  tags metal
  description "A tin lamp no bigger than a thumbnail. It means that Hale vouches for you."
}

character moth {
  name "Moth"
  alias cat
  tags animal
  description "A grey cat with one white foot. The library is hers. The rest of the town is under review."
  in old-library
  stats mental=35
  skills riddles=25
  contests mental
  when defeat { emote "yawns, which is as close to losing as she comes." }
  when victory { emote "washes one paw, victorious." }
  when tick every="7m" {
    if "here(old-marta)" { move self to=old-library }
    else { move self to=market-square }
  }
  when look { emote "looks back for exactly as long." }
  when talk { emote "blinks slowly." }
}
```
