# Vesper House

A house on an island in a grey lake, where every clock stopped at the same
minute. The family had a daughter that nobody will speak of. She walks at night,
and does not know that she may go.

She can be laid to rest in the crypt in two ways:

- by saying her name aloud there. It is on the back of a portrait in the
  gallery, stitched on a sampler in the nursery, and she will write it herself
  for anybody who asks her.
- by laying her locket on the tomb. Lord Vesper has it, and gives it up when he
  loses an argument or a battle of wits.

The crypt is locked. The sexton has the key, and can be beaten, outwitted, or
sent to sleep with a draught from the conservatory. There is also a forgotten
stair, for those who search.

The dead walk from 19 until 5, and meeting them in the dark costs composure. A
candle helps. At noon the clocks forget, and the story can be played again.

A black barge crosses between the landing and Emberfall's river steps.

```kdl
pack vesper-house version="0.1.0" format=1 {
  uses gothic-horror
}

region vesper-house {
  name "Vesper House"
  genre gothic-horror
  visibility public
  entrance black-landing
  setback blue-bedroom
  description "A house in a grey lake, where it is always ten minutes to midnight."
  arrival {
    stats max=60
    skills max=50
    convert tag=light to=candlestick
    convert tag=machine to=clockwork-bird
  }
  when signal name=at-rest {
    describe "Far up in the house, a clock [ticks]{.brass}. Then another. Then all of them, a little out of breath."
  }
  when signal name=clocks-stop {
    describe "Every clock in the house stops, in the middle of a tick."
  }
}
```

## Styles

```kdl
style brass {
  color gold
  font carved
}

style frost {
  color blue
  effect fade
}

style thread {
  color red
  font handwritten
}

style candlelight {
  color orange
  effect glow
}

style epitaph {
  color slate
  font carved
  spacing wide
}
```

## The way in

```kdl
location black-landing {
  name "The Black Landing"
  description """
    A stone jetty, slick with weed. The lake has no far side tonight. A [barge](cmd:"look barge") waits at the last post with nobody aboard, and it is not tied to anything.
    """
  exit north to=yew-avenue
  exit barge to=emberfall:river-steps
  exit void to=void
}

item black-barge {
  name "Black Barge"
  alias barge boat
  tags wood
  fixed
  description """
    The seat is dry, in spite of everything. It goes when you sit down. To cross to Emberfall, [go barge](cmd:"go barge").
    """
  in black-landing
}

location yew-avenue {
  name "The Yew Avenue"
  description """
    Two rows of yews, clipped long ago into people. They have grown since, and it has not been kind to them. The house stands at the end with one window lit.
    """
  exit south to=black-landing
  exit north to=great-hall
  exit east to=chapel
}

location great-hall {
  name "The Great Hall"
  description """
    A staircase made for grand entrances, and dust that shows nobody has made one. The [tall clock](cmd:"look clock") says ten minutes to midnight. It has the air of having said so for years.
    """
  exit south to=yew-avenue
  exit west to=dining-room
  exit east to=study
  exit north to=conservatory
  exit up to=portrait-gallery
}

item tall-clock {
  name "Tall Clock"
  alias clock
  tags wood
  fixed
  description "The pendulum hangs a little to the left, as if it had been told to wait. On the case is a brass plate: [TIME IS A COURTESY]{.brass}."
  when look needs="region.memory.at-rest" { describe "While you watch, the pendulum swings. It is keeping time again." to=actor }
  in great-hall
}
```

## Downstairs

```kdl
location dining-room {
  name "The Dining Room"
  description """
    The table is laid for four. Two people live here. The [candles]{.candlelight} are fresh, the soup is not, and one of the chairs is much smaller than the others.
    """
  exit east to=great-hall
  when enter needs="not here(mrs-thorne)" {
    describe "Overhead, soft steps go to and fro. Somebody is turning down a bed." to=actor
  }
}

item decanter {
  name "Decanter"
  alias wine
  tags glass
  description "Black wine, and always full, however late the dinner. You could [take](cmd:\"take wine\") a bottle of it."
  before take {
    if "actor.has(black-wine)" { stop "You have a bottle already, and one is more than most people finish." }
    create black-wine in=actor
    stop "You fill a bottle from the decanter. The level in it does not change."
  }
  in dining-room
}

item black-wine {
  name "Black Wine"
  alias wine bottle
  tags drink
  description "It smells of plums and old arguments."
}

location study {
  name "The Study"
  description """
    Books to the ceiling, a dead fire, and a desk with a locked drawer. A [family tree](cmd:"look tree") hangs over the mantel, with a hole burned in it.
    """
  exit west to=great-hall
}

item family-tree {
  name "Family Tree"
  alias tree
  tags paper
  fixed
  description "Nine generations of Vespers in gold ink. Beside *Ambrose* there is a second branch, and then a neat round burn, about the size of a cigar."
  in study
}

location conservatory {
  name "The Conservatory"
  description """
    Glass, black leaves, and air like a held breath. A copper [still](cmd:"look still") drips in the corner. The vines have been pulled away from one wall, and have come back.
    """
  exit south to=great-hall
  exit stair to=crypt hidden=#true
  discovery forgotten-stair skill=vigilance difficulty=35 {
    describe "The vines grow round a gap, not over it. Behind them a narrow [stair](cmd:\"go stair\") goes down into the cold." to=actor
    reveal exit=conservatory.stair to=actor
  }
}

item copper-still {
  name "Copper Still"
  alias still
  tags metal still
  fixed
  description "Green at the seams, and still warm. A card is pinned above it: [Seven drops to sleep. Eight to sleep well.]{.thread} Type [recipes](cmd:\"recipes\") to see what you could make."
  in conservatory
}

item nightshade-bush {
  name "Nightshade Bush"
  alias nightshade bush berries
  tags plant
  description "Glossy, dark and perfectly polite about it. You could [take](cmd:\"take berries\") a few berries."
  before take {
    if "actor.has(nightshade)" { stop "You have enough. More than enough, for most purposes." }
    create nightshade in=actor
    stop "You pick a handful of berries. By the time you look back, they have grown again."
  }
  in conservatory
}

item nightshade {
  name "Nightshade"
  alias berries
  tags plant
  description "A handful of black berries. They leave no stain, which is worse."
}

item sleeping-draught {
  name "Sleeping Draught"
  alias draught potion
  tags drink
  description "Black wine with something quieter in it. A generous person would [give](cmd:\"give draught to=sexton\") it to somebody who works nights."
}

recipe draught-making {
  name "Sleeping Draught"
  skill apothecary difficulty=30
  needs black-wine
  needs nightshade
  station tag=still
  makes sleeping-draught
  open
}
```

## Upstairs

Meeting the dead in the dark is frightening. A candlestick prevents the harm.

```kdl
location portrait-gallery {
  name "The Portrait Gallery"
  description """
    Vespers on both sides, all with the same grey eyes. They are very well painted. In the last [portrait](cmd:"look portrait") a boy holds hands with nobody.
    """
  exit down to=great-hall
  exit east to=blue-bedroom
  exit west to=nursery
  exit up to=clock-room
  discovery name-on-canvas skill=vigilance difficulty=30 {
    describe "You turn the last portrait round. The canvas was cut down, but not the writing on the back: [Ambrose and Elspeth, by the lake.]{.thread}" to=actor
    set actor.memory.knows-name #true
  }
  when enter needs="(time.hour >= 19 or time.hour < 5) and not region.memory.at-rest" {
    if "actor.has(candlestick)" {
      describe "Something small steps back from [the light you carry]{.candlelight}, and lets you pass." to=actor
    }
    else {
      describe "In the dark, a small cold hand takes hold of yours. Then it lets go." to=actor
      harm actor composure=4
    }
  }
}

item last-portrait {
  name "Last Portrait"
  alias portrait painting
  tags wood
  fixed
  description "The boy is about ten. His left hand is closed round something that has been painted out. It might be worth a [search](cmd:\"search\")."
  in portrait-gallery
}

location blue-bedroom {
  name "The Blue Bedroom"
  description """
    The bed has been turned down for you. A glass of water stands beside it, with no dust on it at all. Somebody has decided that you are staying.
    """
  exit west to=portrait-gallery
}

location nursery {
  name "The Nursery"
  description """
    A rocking horse, a doll's house, and a window with bars. The small bed is made. On the wall hangs a [sampler](cmd:"look sampler"), with the glass turned to the plaster.
    """
  exit east to=portrait-gallery
}

item sampler {
  name "Sampler"
  tags cotton
  fixed
  description """
    Crooked letters, in red wool: [Elspeth Vesper is my name, and when I'm gone, please say the same.]{.thread}
    """
  when look { set actor.memory.knows-name #true }
  in nursery
}

location clock-room {
  name "The Clock Room"
  description """
    The works of the great clock fill the attic: [wheels, weights and one long rod]{.brass}, all perfectly still. A blanket has been folded into a nest between them.
    """
  exit down to=portrait-gallery
}
```

## The dead

```kdl
location chapel {
  name "The Chapel"
  description """
    Eight pews and no hymn books. The windows show saints who all seem to be looking at the same corner of the floor. Below it, an iron [door](cmd:"look door") leads down.
    """
  exit west to=yew-avenue
  exit down to=crypt {
    before use needs="not actor.has(crypt-key)" {
      stop "The iron door is locked. From the other side comes a sound like someone waiting quietly."
    }
  }
}

item iron-door {
  name "Iron Door"
  alias door
  tags metal
  fixed
  description "Cold, plain, and polished by hands. The sexton keeps the key on his belt."
  in chapel
}

item crypt-key {
  name "Crypt Key"
  alias key
  tags metal
  description "As long as your hand. The teeth are worn to the shape of one lock."
}

location crypt {
  name "The Crypt"
  description """
    Nine Vespers lie here under nine carved names. The tenth [tomb](cmd:"look tomb") is small, and the stone is blank.
    """
  exit up to=chapel
  exit stair to=conservatory
  when hear match="elspeth" {
    if "region.memory.at-rest" {
      describe "The name goes round the walls once more, and is content." to=actor
    }
    else {
      describe "The name goes into the stone like water into sand. Letters rise to meet it: [ELSPETH]{.epitaph}."
      set region.memory.at-rest #true
      set actor.memory.freed-her #true
      signal at-rest
    }
  }
}

item small-tomb {
  name "Small Tomb"
  alias tomb stone grave
  tags stone
  fixed
  description "There is no name on it, only a hollow in the lid, the size of a locket. Frost has grown round the hollow in the shape of a question."
  when look needs="region.memory.at-rest" { describe "Tonight there are letters above the hollow, as if they had always been there: [ELSPETH]{.epitaph}." to=actor }
  when use item=silver-locket {
    if "region.memory.at-rest" {
      describe "She has all that she needs tonight." to=actor
    }
    else {
      describe "The locket settles into the hollow. Inside, a boy and a girl are laughing at the painter. The frost lets go of the stone, one letter at a time: [ELSPETH]{.epitaph}."
      remove silver-locket
      set region.memory.at-rest #true
      set actor.memory.freed-her #true
      signal at-rest
    }
  }
  when time at=12 {
    if "region.memory.at-rest" {
      set region.memory.at-rest #null
      signal clocks-stop
    }
  }
  in crypt
}

item silver-locket {
  name "Silver Locket"
  alias locket
  tags silver
  description "Two children, painted very small. The clasp is worn from being opened every night. There is a hollow this size on a stone somewhere."
}
```

## Things from elsewhere

```kdl
item candlestick {
  name "Candlestick"
  alias candle light lamp
  tags light metal
  description "Three candles in tarnished silver. The flames lean towards doors a moment before they open."
  when use {
    if "self.memory.lit" {
      set self.memory.lit #null
      describe "You pinch out the flames. The dark comes closer, to see who did that."
    }
    else {
      set self.memory.lit #true
      describe "Three [small flames]{.candlelight} stand up straight, like servants."
    }
  }
}

item clockwork-bird {
  name "Clockwork Bird"
  alias bird
  tags machine
  description "Brass feathers and a key in its back. It sings when nobody has wound it, and always the same four notes."
}
```

## The household

```kdl
character pale-girl {
  name "The Pale Girl"
  alias girl ghost elspeth
  tags spirit
  description "Nine years old, in a wet white dress. She is easiest to see when you look a little to one side."
  in clock-room
  when time at=19 { move self to=portrait-gallery }
  when time at=23 { move self to=nursery }
  when time at=5 {
    if "not region.memory.at-rest" { move self to=clock-room }
  }
  when talk {
    if "region.memory.at-rest" { say "I can hear them ticking." }
    else {
      say "You can see me. Mostly they lay a place, and look at the chair."
      describe "You could ask her about [her name](cmd:\"ask girl about='her name'\")." to=actor
    }
  }
  when signal name=at-rest {
    move self to=black-landing
    after "5s" { say "It came back for me. I thought it had forgotten." }
  }
  when signal name=clocks-stop { move self to=clock-room }
}

scene name-talk {
  with pale-girl
  topic "her name"
  needs "not region.memory.at-rest"
  do {
    describe "She opens her mouth, and no sound comes. So she breathes on the nearest cold thing and writes with one finger: [E L S P E T H]{.frost}." to=actor
    set actor.memory.knows-name #true
    say "It has to be said *there*. Nobody will."
  }
}

character mrs-thorne {
  name "Mrs Thorne"
  alias thorne housekeeper
  tags human servant
  description "Black dress, white collar, and a ring of keys with one empty hook. She moves as if the floor might report her."
  in dining-room
  when time at=22 { move self to=blue-bedroom }
  when time at=6 { move self to=dining-room }
  when enter once=actor {
    say "You will be staying, then. They all think that they will not."
  }
  when talk {
    if "actor.composure < 15" {
      say "You have met her. Sit. Drink this, and do not look at the window."
      heal actor composure=8
      describe "The tea is black, sweet and fierce. Your hands stop shaking." to=actor
    }
    else {
      if "region.memory.at-rest" { say "Listen to that. Ticking! I shall have to dust them." }
      else { say "Dinner is at eight. It has been at eight for a very long time." }
    }
  }
}

scene chair-talk {
  with mrs-thorne
  topic "the small chair"
  needs "not region.memory.at-rest"
  do {
    say "I lay a place for her. His lordship has never told me to stop, and never told me to begin. He had her name taken off everything. It was the only way that he could stay in the house."
  }
}

scene key-talk {
  with mrs-thorne
  topic "the crypt"
  needs "not region.memory.at-rest"
  do {
    say "The sexton has my key. He does not fight fair, he does not read much, and he has never once refused a drink. There was another way down, when the old lady grew her vines. I would not know about that."
  }
}

scene watch-talk {
  with mrs-thorne
  topic "a keepsake"
  needs "actor.memory.freed-her"
  once
  do {
    say "This was the old lord's. It stopped with the rest of them. It is going now, and I would rather that it went with you."
    create running-watch in=actor
  }
}

item running-watch {
  name "Running Watch"
  alias watch
  tags metal
  description "It says ten minutes to midnight, and then, while you look, it says nine."
}

character lord-vesper {
  name "Lord Vesper"
  alias vesper ambrose lord
  tags human noble
  description "Not old, but he has been practising. He wears a glove on his left hand only, and never takes his eyes off the fire that is not lit."
  in study
  stats physical=30 mental=50 social=45 mental.resistance=35 social.resistance=35
  skills forbidden-lore=30 authority=30
  contests mental social
  when enter once=actor {
    say "Sit, if you must. Do not touch the clocks."
  }
  when talk {
    if "region.memory.at-rest" { say "I was ten. I was told to hold her hand. I have been holding it ever since. Thank you, {actor.name}." }
    else { say "There were only ever nine of us in the crypt. Count them." }
  }
  when hear match="elspeth" { emote "closes his gloved hand, hard. “We do not use that name in this house.”" }
  when conflict kind=social { say "You will find me very well defended. It is all that I have done." }
  when conflict kind=mental { say "You wish to compare ghosts? Very well." }
  when defeat {
    say "The ice was thin, and I let go. There. It has been said, and the roof is still on."
    if "not actor.has(silver-locket)" {
      describe "He pulls off the glove. A locket has been in his palm so long that it has left its shape there. He gives it to you." to=actor
      create silver-locket in=actor
    }
  }
  when victory { say "Mrs Thorne will show you to your room. You will find that you have one." }
}

character sexton {
  name "The Sexton"
  alias silas gravedigger
  tags human
  description "Mud to the knees, a spade across his lap, and an iron key on his belt. He smiles like a gate."
  in chapel
  stats physical=45 mental=35
  skills sabres=25 forbidden-lore=20
  contests physical mental
  when talk {
    if "actor.has(crypt-key)" { say "You will bring that back. They always bring it back." }
    else { say "Nobody goes down until they are carried. Got a drink on you?" }
  }
  when give item=sleeping-draught {
    remove sleeping-draught
    say "Now *that* is manners."
    emote "drinks it in one, slides gently down the pew, and begins to snore."
    if "not actor.has(crypt-key)" {
      create crypt-key in=actor
      describe "You lift the key from his belt." to=actor
    }
  }
  when conflict kind=physical { say "I always win in the end, you know. It is only a matter of when." }
  when conflict kind=mental { say "Riddle me, then. I have heard them all, and buried the people who told me." }
  when defeat {
    say "Take it, take it. It is only a door."
    if "not actor.has(crypt-key)" { create crypt-key in=actor }
  }
  when victory { say "Measure you up, shall I? No? Another day." }
}

character raven {
  name "Raven"
  alias bird
  tags animal
  description "It is sitting where a raven would. It seems to find this as funny as you do."
  in yew-avenue
  when tick every="8m" { emote "says something that is nearly a word." }
  when talk { say "Nine. Nine. *Ten.*" }
}
```
