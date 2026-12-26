# Candle Station

A relay station that circles a burnt-out star. Its beacon guides ships through
the dark, so everyone calls it the Candle. It is the first region of another
genre, and shows what happens when people and things arrive from elsewhere.

A mirror in Emberfall's library leads to the observation deck and back. Lamps
become glow rods here. Wax and cotton are refused, because the air is rich and
fire is the one thing a station fears.

One of the lifts on the concourse also stops at a hotel in Rainmarket.

The beacon is failing, and needs a flux regulator. There are three ways to get
one: win it from Captain Sable in a fight, a debate or a battle of wits; build
one from two circuit boards in the workshop; or find the spare that somebody hid
in the maintenance shaft. The beacon burns through its regulator at midnight, so
the story can be played again.

```kdl
pack candle-station version="0.2.0" format=1 {
  uses space-opera
}

region candle-station {
  name "Candle Station"
  genre space-opera
  visibility public
  entrance docking-ring
  setback medbay
  description "A relay station at the edge of the charts, keeping one light on for whoever is still out there."
  arrival {
    stats max=70
    skills max=60
    convert tag=light to=glow-rod
    refuse tag=wax
    refuse tag=cotton
  }
  when signal name=beacon-lit {
    describe "Every window on the station fills with [white light]{.beam}. It sweeps past, and comes round again."
  }
  when signal name=beacon-dark {
    describe "The deck shudders. Outside, [the beam]{.beam} stutters, thins, and goes out."
  }
}
```

## Styles

```kdl
style beam {
  color gold
  effect glow
}

style screen {
  color teal
  font typed
}

style alert {
  color red
  font typed
}

style hull {
  color slate
  font printed
  spacing wide
}
```

## The ring

```kdl
location docking-ring {
  name "The Docking Ring"
  description """
    Twelve berths curve up and out of sight in both directions, and eleven of them are empty. Stencilled letters say [CANDLE STATION]{.hull}. Below, in marker pen, someone has added [last one out, leave it on]{.hull}.
    """
  exit in to=concourse
  exit down to=cargo-hold
  exit void to=void
}

location concourse {
  name "The Concourse"
  description """
    Shops for four thousand people, shuttered for forty. One noodle counter is still open and smells wonderful. An old [status board](cmd:"look board") flickers above the [lifts](cmd:"look lifts").
    """
  exit out to=docking-ring
  exit up to=observation-deck
  exit fore to=bridge
  exit aft to=workshop
  exit port to=medbay
  exit lift to=rainmarket:thirteenth-floor
}

item station-lifts {
  name "Lifts"
  alias lift elevator
  tags metal
  fixed
  description """
    Two of them work. The third has a brass cage that does not match, and a smell of rain. Its only button says [13]{.hull}. To step in, [go lift](cmd:"go lift").
    """
  in concourse
}

item status-board {
  name "Status Board"
  alias board status
  tags machine
  fixed
  description """
    [AIR: GOOD. WATER: GOOD. NOODLES: GOOD.]{.screen} The last line blinks. [BEACON: SEE COMMANDER VANCE.]{.alert}
    """
  in concourse
}

item power-cell {
  name "Power Cell"
  alias cell battery
  tags machine power
  description "A squat grey brick, warm on one side. It would keep a small light going for years."
  in concourse
}

location observation-deck {
  name "The Observation Deck"
  description """
    A dome of old glass, with the dead star hanging in it like a coal. Benches face the view. A tall wooden [mirror](cmd:"look mirror") stands among them, and nobody remembers bolting it down.
    """
  exit down to=concourse
  exit mirror to=emberfall:old-library
}

item tall-mirror {
  name "Tall Mirror"
  alias mirror glass
  tags wood glass
  fixed
  description """
    The frame is carved with lamps. It reflects bookshelves, dust and afternoon light, none of which are behind you. To step through, [go mirror](cmd:"go mirror").
    """
  in observation-deck
}

location medbay {
  name "The Medbay"
  description """
    Six beds, one of them slept in. The lights are kept low, and something is always ticking. A card on the wall reads [YOU ARE GOING TO BE FINE]{.screen}.
    """
  exit starboard to=concourse
}

location bridge {
  name "The Bridge"
  description """
    Forty consoles, three of them lit. The big window looks along the station's spine to the [beacon housing]{.hull}, and the big chair in front of it is empty because the commander prefers to stand.
    """
  exit aft to=concourse
}
```

## Below

```kdl
location workshop {
  name "The Workshop"
  description """
    Drawers up to the ceiling, each labelled in a different hand. A [fabricator](cmd:"look fabricator") hums to itself in the corner, pleased to be needed.
    """
  exit fore to=concourse
  exit down to=reactor-gallery
}

item fabricator {
  name "Fabricator"
  tags machine fabricator
  fixed
  description "It can build most things, if you feed it the parts and speak kindly. Type [recipes](cmd:\"recipes\") to see what it knows."
  in workshop
}

item scorched-board {
  name "Scorched Board"
  alias board circuit
  tags machine circuit
  description "A circuit board with one dead corner. The rest looks willing."
  in workshop
}

location reactor-gallery {
  name "The Reactor Gallery"
  description """
    A walkway round a well of [blue-white light]{.beam}. The rail is worn smooth. It is the warmest place on the station, and people come here to think.
    """
  exit up to=workshop
  exit out to=airlock
}

item spare-board {
  name "Spare Board"
  alias board circuit
  tags machine circuit
  description "A circuit board, still in its wrapper. The date on it is older than you are."
  in reactor-gallery
}

location cargo-hold {
  name "The Cargo Hold"
  description """
    Crates in nets, drifting a little, as if asleep. One corner has been made into an office, with a rug, a lamp and a [star chess]{.screen} board.
    """
  exit up to=docking-ring
  exit shaft to=maintenance-shaft hidden=#true
  discovery loose-panel skill=scanning difficulty=30 {
    describe "The dust on one wall panel is too clean. It swings aside, and there is a [shaft](cmd:\"go shaft\") behind it." to=actor
    reveal exit=cargo-hold.shaft to=actor
  }
}

location maintenance-shaft {
  name "The Maintenance Shaft"
  description """
    Pipes on every side, and a crawlway that was measured for somebody smaller. Forty years of engineers have scratched their initials here.
    """
  exit out to=cargo-hold
  discovery hidden-spare skill=scanning difficulty=40 {
    describe "Behind the third pipe, wrapped in a glove, is a flux regulator. The tag says: [for a rainy day]{.hull}." to=actor
    if "not actor.has(flux-regulator)" { create flux-regulator in=actor }
  }
}
```

## Outside

The hull cannot be reached without a suit. The rule sits on the exit itself.

```kdl
location airlock {
  name "The Airlock"
  description """
    Two heavy doors, a bench between them, and a [suit rack](cmd:"look rack"). A sign says [CHECK YOUR SEALS]{.alert}, and under it, [CHECK YOUR FRIEND'S SEALS]{.alert}.
    """
  exit in to=reactor-gallery
  exit out to=beacon-housing {
    before use needs="not actor.has(vacuum-suit)" {
      stop "The outer door will not open for you without a suit. It is very firm about this."
    }
  }
}

item vacuum-suit {
  name "Vacuum Suit"
  alias suit
  tags clothing
  description "Orange, patched at both knees, and as comfortable as a tent. The name on the chest has been changed six times."
  in airlock
}

item suit-rack {
  name "Suit Rack"
  alias rack
  tags metal
  fixed
  description "Twenty suits, all orange. If the bench is empty, [use rack](cmd:\"use rack\") to take one."
  when use {
    if "actor.has(vacuum-suit)" { describe "You have a suit already, and one is plenty." to=actor }
    else {
      create vacuum-suit in=actor
      describe "You pull a suit off its hook. It sighs." to=actor
    }
  }
  in airlock
}

location beacon-housing {
  name "The Beacon Housing"
  description """
    You stand on the outside of the world, held on by your boots. The dead star fills half the sky. In front of you is the [beacon](cmd:"look beacon"), a lens the size of a house.
    """
  exit in to=airlock
  when enter needs="region.memory.beacon-lit" {
    describe "[The beam]{.beam} goes round above you, slow as breathing." to=actor
  }
}

item beacon {
  name "Beacon"
  alias light lens
  tags machine
  fixed
  description "Behind the lens is an open bracket. It is exactly the shape of a flux regulator."
  when use item=flux-regulator {
    if "region.memory.beacon-lit" {
      describe "It is already burning. Keep that one for a rainy day." to=actor
    }
    else {
      set region.memory.beacon-lit #true
      set actor.memory.lit-beacon #true
      remove flux-regulator
      describe "The regulator clicks home. For a moment there is nothing at all." to=actor
      signal beacon-lit
    }
  }
  when time at=0 {
    if "region.memory.beacon-lit" {
      set region.memory.beacon-lit #null
      signal beacon-dark
    }
  }
  in beacon-housing
}
```

## Making things

```kdl
item flux-regulator {
  name "Flux Regulator"
  alias regulator
  tags machine flux
  description "A glass cylinder with a slow spark walking up and down inside it."
}

item glow-rod {
  name "Glow Rod"
  alias rod light lamp
  tags light machine
  description "A slim tube of cold light. It gives off no heat at all, which on a station is good manners."
  when use {
    if "self.memory.lit" {
      set self.memory.lit #null
      describe "The rod dims and goes out."
    }
    else {
      set self.memory.lit #true
      describe "The rod fills with [clean white light]{.beam}."
    }
  }
}

recipe regulator-building {
  name "Flux Regulator"
  skill systems difficulty=35
  needs tag=circuit count=2
  station tag=fabricator
  makes flux-regulator
}

recipe glow-rod-building {
  name "Glow Rod"
  skill systems difficulty=20
  needs tag=power
  station tag=fabricator
  makes glow-rod
  open
}
```

## People

```kdl
character commander-vance {
  name "Commander Vance"
  alias vance commander
  tags human officer
  description "Her uniform is thirty years old and perfectly pressed. She watches the window as if it might try something."
  in bridge
  when enter once=actor {
    say "Mind the third step. Everything else here you may trip over freely."
  }
  when talk {
    if "actor.memory.lit-beacon" { say "I can see it from here, {actor.name}. I can see it from everywhere. That is the point of it." }
    else {
      if "region.memory.beacon-lit" { say "The Candle is burning. Long may it." }
      else { say "The beacon is out, and there is a ship due. I would rather those two things did not meet." }
    }
  }
  when signal name=beacon-lit { say "There she is. Log the time." }
}

scene beacon-talk {
  with commander-vance
  topic "the beacon"
  needs "not region.memory.beacon-lit"
  do {
    say "It needs a flux regulator, fitted by hand, from outside. Captain Sable has one and knows what it is worth. Ollo thinks you could build one. And the old crew swore there was a spare, but they swore a great deal."
  }
}

scene ship-talk {
  with commander-vance
  topic "the ship"
  do {
    say "The *Patient Margin*. Two hundred people and a cargo of seeds. They set out nine years ago, and steered by us the whole way."
  }
}

scene thanks-talk {
  with commander-vance
  topic "a reward"
  needs "actor.memory.lit-beacon"
  once
  do {
    say "We have no money. We do have these. They are only given to people who kept the light."
    create keepers-pin in=actor
  }
}

item keepers-pin {
  name "Keeper's Pin"
  alias pin
  tags metal
  description "A tiny brass candle, with the date left blank for you to fill in."
}

character ollo {
  name "Ollo"
  alias engineer
  tags human engineer
  description "Small, quick, and never seen without a spanner. There is a second spanner behind one ear."
  in workshop
  when time at=8 { move self to=workshop }
  when time at=20 { move self to=reactor-gallery }
  when talk {
    say "If it hums, it is happy. If it whistles, leave the room."
  }
  when craft item=flux-regulator {
    say "Look at that. Look at that! Now take it outside before I get attached."
  }
}

scene building-talk {
  with ollo
  topic "building a regulator"
  do {
    say "Two circuit boards and the fabricator. There is a scorched one in here, and a spare down in the gallery. Go gently, it can tell when you are guessing."
  }
}

scene mirror-talk {
  with ollo
  topic "the mirror"
  do {
    say "It was here before the station. We built the deck round it. Things change when they come through: a lantern went past me once, and by the time I looked again it was a glow rod."
  }
}

scene lift-talk {
  with ollo
  topic "the odd lift"
  do {
    say "It goes to a floor that we have not got. I went once. It was raining, and I had only packed for vacuum."
  }
}

character captain-sable {
  name "Captain Sable"
  alias sable captain
  tags human trader
  description "Velvet coat, magnetic boots, and a smile that has already counted your money."
  in cargo-hold
  stats physical=45 mental=40 social=45 mental.resistance=30
  skills batons=30 gambits=25 diplomacy=30
  contests physical mental social
  when enter once=actor {
    say "Welcome to my office. Everything is for sale except the rug."
  }
  when talk {
    say "I have a regulator, yes. I also have a sense of occasion. Fight me for it, talk me out of it, or beat me at star chess."
  }
  when conflict kind=physical { say "Mind the rug." }
  when conflict kind=mental { say "White or black? You will lose either way, but it is polite to ask." }
  when conflict kind=social { say "Oh good, a speech." }
  when defeat {
    say "Well. I do hate to lose, but I hate a dark sky more. Take it."
    if "not actor.has(flux-regulator)" { create flux-regulator in=actor }
  }
  when victory { say "Come back when you have practised." }
}

character pip {
  name "Pip"
  alias drone
  tags machine drone
  description "A maintenance drone the size of a teapot. Someone has painted whiskers on it."
  in observation-deck
  when tick every="8m" {
    if "here(ollo)" { move self to=observation-deck }
    else { move self to=workshop }
  }
  when look { emote "tilts, and looks at you from slightly further left." }
  when talk { emote "plays four notes, the last of them hopeful." }
  when hear match="cat, moth" { emote "plays a long, low, wistful note at the mirror." }
}
```
