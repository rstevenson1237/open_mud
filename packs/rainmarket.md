# Rainmarket

A city district where it has rained for eleven days. Augie Lamb, a pawnbroker,
was found dead on Tuesday night, and the police would like it to be a robbery.

The case can be solved with any two pieces of evidence, handed to Inspector
Crane, and the right name:

- a pawn ticket, found by searching the shop
- a photograph, developed from the film in the shop's camera
- a cufflink, won from Fitch in a fight or an argument, or seen in the alley
  drain by anybody who shines a torch into it
- a statement, from Dolores Finch at the Low Note

A confession is enough by itself. It takes an argument or a battle of wits with
Councilman Voss, who did it. His lawyers have him out by six the next morning,
so he is there for the next detective.

The service lift on the hotel's thirteenth floor also stops at Candle Station.

```kdl
pack rainmarket version="0.1.0" format=1 {
  uses noir-mystery
}

region rainmarket {
  name "Rainmarket"
  genre noir-mystery
  visibility public
  entrance hotel-lobby
  setback diner
  description "Eleven days of rain, one dead pawnbroker, and nobody who saw a thing."
  arrival {
    stats max=65
    skills max=60
    convert tag=light to=pocket-torch
    convert tag=machine to=valve-radio
  }
  when signal name=case-closed {
    describe "Sirens go up the hill to the Meridian. Ten minutes later the newsboys are shouting: [COUNCILMAN HELD IN LAMB CASE]{.headline}."
    set region.memory.voss-held #true
    move councilman-voss to=precinct
  }
}
```

## Styles

```kdl
style neon {
  color rose
  effect glow
}

style headline {
  font printed
  spacing wide
}

style typed {
  color slate
  font typed
}

style scrawl {
  color blue
  font handwritten
}
```

## The Meridian

```kdl
location hotel-lobby {
  name "The Meridian Lobby"
  description """
    Marble, brass and wet umbrellas. The [HOTEL MERIDIAN]{.neon} sign buzzes over the door, and the night clerk is asleep behind yesterday's [newspaper](cmd:"look newspaper").
    """
  exit out to=meridian-street
  exit up to=thirteenth-floor
  exit void to=void
}

item newspaper {
  name "Evening Clarion"
  alias newspaper paper clarion
  tags paper
  fixed
  description """
    [PAWNBROKER SLAIN]{.headline} Augustus Lamb, 61, was found in his shop on Tuesday night. [Inspector Crane calls it a robbery.]{.typed} Someone has written in the margin: [Then why was the till full?]{.scrawl}
    """
  in hotel-lobby
}

location thirteenth-floor {
  name "The Thirteenth Floor"
  description """
    The hotel's plans go from twelve to fourteen. A long carpet runs from a [service lift](cmd:"look lift") at one end to the door of the penthouse at the other. Someone up here is playing a gramophone, softly.
    """
  exit down to=hotel-lobby
  exit penthouse to=penthouse {
    before use needs="not (actor.has(pawn-ticket) or actor.has(photograph) or actor.has(cufflink) or actor.has(statement) or actor.memory.proof > 0)" {
      stop "A man with no neck fills the doorway. “The councilman sees nobody without a reason. Come back with a reason.”"
    }
  }
  exit lift to=candle-station:concourse
}

item service-lift {
  name "Service Lift"
  alias lift elevator
  tags metal
  fixed
  description """
    A brass cage with one button too many. The extra one has a small star on it, and is worn from use. To step in, [go lift](cmd:"go lift").
    """
  in thirteenth-floor
}

location penthouse {
  name "The Penthouse"
  description """
    White carpet, white piano, black windows. The whole of Rainmarket glitters down there, and from this height you cannot smell it.
    """
  exit out to=thirteenth-floor
  when enter needs="not here(councilman-voss)" {
    describe "Nobody is home. The gramophone has reached the end of its record, and ticks." to=actor
  }
}
```

## The street

```kdl
location meridian-street {
  name "Meridian Street"
  description """
    Rain, headlights, rain. The gutters are running like rivers with somewhere to be. Down the block one [neon note]{.neon} blinks above some basement steps.
    """
  exit in to=hotel-lobby
  exit east to=pawnshop
  exit west to=diner
  exit south to=pier-nine
  exit north to=precinct
  exit down to=low-note
  exit upstairs to=clarion-office
}

location diner {
  name "The All-Night Diner"
  description """
    Six stools, four booths, and coffee that could hold up a bridge. The window has steamed over, and somebody has drawn a small sad face in it.
    """
  exit out to=meridian-street
}

location low-note {
  name "The Low Note"
  description """
    A basement full of smoke and brass. The tables are the size of dinner plates, so that nobody can sit far from a secret. A [microphone]{.neon} stands in the only good light.
    """
  exit up to=meridian-street
  when enter needs="not here(dolores-finch)" {
    describe "The chairs are up on the tables. The barman does not look round. “Dolores? Over at the diner till six. Same as every day.”" to=actor
  }
}

location clarion-office {
  name "The Clarion Office"
  description """
    Typewriters, ashtrays and a clock that is always at deadline. A red bulb burns over the door of the [darkroom](cmd:"look darkroom").
    """
  exit down to=meridian-street
}

item darkroom {
  name "Darkroom"
  tags darkroom
  fixed
  description "Trays, tongs and a line of drying prints. Ink lets anybody use it who asks nicely or does not ask. If you have film, type [recipes](cmd:\"recipes\")."
  in clarion-office
}

location precinct {
  name "The Ninth Precinct"
  description """
    Green paint to the shoulder and cream paint above it. A phone rings on an empty desk. The inspector's door has [HOMICIDE]{.headline} on the glass, and a crack through the O.
    """
  exit south to=meridian-street
}

location pier-nine {
  name "Pier Nine"
  description """
    The city stops here, and the black water takes over. Crane hooks swing in the rain. The warehouse door is open by exactly one man's width.
    """
  exit north to=meridian-street
}
```

## The scene of the crime

```kdl
location pawnshop {
  name "Lamb's Pawnshop"
  description """
    Three brass balls outside, a chalk outline inside. Guitars, medals and wedding rings wait in glass cases for people who are not coming back. An old [camera](cmd:"look camera") points at the door.
    """
  exit west to=meridian-street
  exit back to=back-alley
  discovery torn-ticket skill=observation difficulty=30 {
    describe "The ticket book is one short. You find the missing one where a careful man would put it, under the till's false bottom." to=actor
    if "not actor.has(pawn-ticket)" { create pawn-ticket in=actor }
  }
}

item till {
  name "Till"
  tags metal
  fixed
  description "Forty-one dollars, all still here. Robbers are not what they were. It might be worth a [search](cmd:\"search\")."
  in pawnshop
}

item camera {
  name "Shop Camera"
  alias camera
  tags glass
  fixed
  description "A wire runs from the shutter to the door, so that it takes a picture of whoever comes in late. The police did not notice. [Use the camera](cmd:\"use camera\") to open the back."
  when use {
    if "actor.has(exposed-film) or actor.has(photograph)" { describe "You have what it saw." to=actor }
    else {
      create exposed-film in=actor
      describe "You wind back the film and slip it out. One frame has been used since Tuesday. There is a darkroom at the *Clarion*." to=actor
    }
  }
  in pawnshop
}

location back-alley {
  name "The Back Alley"
  description """
    Fire escapes, dustbins, and rain coming down four storeys to get here. Water gurgles into a [storm drain](cmd:"look drain"). Nobody has been this way since Tuesday, except in a hurry.
    """
  exit in to=pawnshop
}

item storm-drain {
  name "Storm Drain"
  alias drain grate
  tags metal
  fixed
  description "Something might be down there, but it is as black as a banker's heart. If you had a torch you could [use torch on=drain](cmd:\"use torch on=drain\")."
  when use item=pocket-torch {
    if "actor.has(cufflink) or actor.memory.gave-cufflink" { describe "Only rain, now." to=actor }
    else {
      describe "The beam finds a wink of gold on a ledge below the grate. You get two fingers to it, and then you have a cufflink." to=actor
      create cufflink in=actor
    }
  }
  in back-alley
}
```

## Evidence

```kdl
item pawn-ticket {
  name "Pawn Ticket"
  alias ticket
  tags paper evidence
  description """
    [No. 4471. One letter, sealed, held for a gentleman. Pays fifty a month to keep it so. E.V.]{.typed}
    """
}

item exposed-film {
  name "Exposed Film"
  alias film
  tags film
  description "A roll of film in a tin. Whatever it saw, it saw in the dark."
  when use { describe "It needs a darkroom. There is one at the *Clarion*, where you can [craft photograph](cmd:\"craft photograph\")." to=actor }
}

item photograph {
  name "Photograph"
  alias photo picture
  tags paper evidence
  description "A man in the shop doorway, with one hand up against the flash. His cuff is hanging open. You have seen that chin on election posters."
}

item cufflink {
  name "Gold Cufflink"
  alias cufflink
  tags metal evidence
  description "Gold, and engraved: [E.V., from the Harbour Club]{.scrawl}. It has lost its twin."
}

item statement {
  name "Signed Statement"
  alias statement
  tags paper evidence
  description """
    [I saw Edmund Voss come out of Lamb's back door on Tuesday at a quarter to twelve. He was not running. He was counting. D. Finch.]{.scrawl}
    """
}

item confession {
  name "Signed Confession"
  alias confession
  tags paper evidence
  description "Two lines, in a beautiful hand, on hotel paper. He has signed it the way he signs everything, as if it were a favour."
}

recipe develop-photograph {
  name "Photograph"
  skill tradecraft difficulty=30
  needs exposed-film
  station tag=darkroom
  makes photograph
  open
}
```

## Things from elsewhere

```kdl
item pocket-torch {
  name "Pocket Torch"
  alias torch flashlight light lamp
  tags light metal
  description "Chrome, dented, and heavier than it needs to be. People in this line of work like that in a torch."
  when use {
    if "self.memory.lit" {
      set self.memory.lit #null
      describe "The torch clicks off."
    }
    else {
      set self.memory.lit #true
      describe "The torch clicks on, and the rain turns to silver in front of it."
    }
  }
}

item valve-radio {
  name "Valve Radio"
  alias radio
  tags machine
  description "It picks up dance bands, police calls and, very late, a voice reading out the names of stars."
}
```

## People

```kdl
character inspector-crane {
  name "Inspector Crane"
  alias crane inspector
  tags human police
  description "A long grey man in a long grey coat. He has been six months from his pension for about nine years."
  in precinct
  when talk {
    if "actor.memory.solved" { say "{actor.name}. Sit down. The coffee is terrible, but you have earned it." }
    else {
      say "Lamb? Robbery. Unless you know better, in which case bring me something I can hold."
      describe "You could [ask crane about=\"who did it\"](cmd:\"ask crane about='who did it'\") when you are ready, or give him evidence." to=actor
    }
  }
  when give item=pawn-ticket {
    remove pawn-ticket
    if "actor.memory.gave-ticket" { say "I have this one." }
    else {
      set actor.memory.gave-ticket #true
      add actor.memory.proof 1
      say "Hush money. So Lamb was squeezing somebody, and somebody got tired of it."
    }
  }
  when give item=photograph {
    remove photograph
    if "actor.memory.gave-photograph" { say "I have this one." }
    else {
      set actor.memory.gave-photograph #true
      add actor.memory.proof 1
      say "The shop had a camera? My boys were in there for three hours. Do not tell anyone."
    }
  }
  when give item=cufflink {
    remove cufflink
    if "actor.memory.gave-cufflink" { say "I have this one." }
    else {
      set actor.memory.gave-cufflink #true
      add actor.memory.proof 1
      say "The Harbour Club. They will not let me in to use the telephone."
    }
  }
  when give item=statement {
    remove statement
    if "actor.memory.gave-statement" { say "I have this one." }
    else {
      set actor.memory.gave-statement #true
      add actor.memory.proof 1
      say "She signed it? She would not tell me the time."
    }
  }
  when give item=confession {
    remove confession
    if "actor.memory.gave-confession" { say "I have this one." }
    else {
      set actor.memory.gave-confession #true
      add actor.memory.proof 2
      say "Well, I will be. It is even spelled correctly."
    }
  }
  when hear match="lamb, robbery" { say "Forty-one dollars in the till. I know. Everybody keeps telling me." }
}

scene accusation {
  with inspector-crane
  topic "who did it"
  needs "not actor.memory.solved"
  do {
    say "All right. Who killed Augie Lamb?"
  }
  choice "Dolores Finch, the singer" {
    say "I had her in for an hour. She sang for the desk sergeant and he gave her his umbrella. She was on stage until half past eleven, and in front of a taxi driver after that. Try again."
    harm actor composure=3
  }
  choice "Fitch, from the pier" {
    say "Fitch would have taken the till. Fitch would have taken the *door*. Try again."
    harm actor composure=3
  }
  choice "Councilman Edmund Voss" {
    if "actor.memory.proof >= 2" {
      emote "looks at the desk, then at you, and reaches for his hat."
      say "I was going to retire quietly, you know."
      set actor.memory.solved #true
      signal case-closed
      create private-licence in=actor
      describe "He signs something and pushes it across the desk. It is a private detective's licence, and it has your name on it." to=actor
    }
    else {
      say "He plays golf with the mayor. I believe you, and it is worth nothing. Bring me two things that a jury can pass round."
    }
  }
  choice "Say nothing yet" {
    say "That is the first sensible thing I have heard today."
  }
}

item private-licence {
  name "Private Licence"
  alias licence license
  tags paper
  description "It lets you ask questions for money. It does not say that anybody has to answer."
}

character dolores-finch {
  name "Dolores Finch"
  alias dolores finch singer
  tags human singer
  description "Green dress, low voice. She looks at the door every time it opens, and is sorry every time."
  in low-note
  when time at=3 { move self to=diner }
  when time at=18 { move self to=low-note }
  when tick every="9m" { emote "hums four bars of something, and stops before the end." }
  when talk {
    if "actor.memory.solved" { say "I slept last night, {actor.name}. First time since Tuesday." }
    else { say "If you want a song, there is a tin on the piano. If you want to talk about Tuesday, there is not." }
  }
  when hear match="voss, councilman" { emote "puts her glass down very carefully." }
}

scene tuesday-talk {
  with dolores-finch
  topic "Tuesday night"
  needs "not (actor.memory.solved or actor.has(statement) or actor.memory.gave-statement)"
  do {
    say "I went out the back for some air. That is all. A girl is allowed air."
  }
  choice "Tell her that Lamb deserves better than a robbery" {
    roll charm difficulty=35 {
      success {
        say "He let me have my mother's ring back for a song. A real one. I sang it in the shop. All right. Give me the pen."
        create statement in=actor
        describe "She writes three lines, signs them, and does not read them again." to=actor
      }
      failure {
        say "Everybody deserves better. Look around you."
        harm actor composure=2
      }
    }
  }
  choice "Show her the pawn ticket" needs="actor.has(pawn-ticket)" {
    say "E.V. So you know already. Then I am not the one who told you. Give me the pen."
    create statement in=actor
    describe "She writes three lines, signs them, and does not read them again." to=actor
  }
  choice "Leave her be" {
    say "You are the first one who has."
  }
}

character fitch {
  name "Fitch"
  tags human crook
  description "He is five feet tall and wears a coat for six. Something gold is on his finger, and it is not a ring."
  in pier-nine
  stats physical=45 social=40 social.resistance=30
  skills fisticuffs=30 pressure=25
  contests physical social
  when enter once=actor {
    say "Pier's closed. So is my mouth."
  }
  when talk {
    say "I found a thing in an alley. Finding is legal. You want it, you take it off me, or you give me a good enough reason."
  }
  when conflict kind=physical { say "Oh, thank heaven. I was bored." }
  when conflict kind=social { say "Go on, then. Use long words." }
  when defeat {
    say "Take it! It is bad luck anyway. It was in the alley behind Lamb's, still warm."
    if "not actor.has(cufflink)" { create cufflink in=actor }
  }
  when victory { say "Mind the edge on your way out." }
}

character ink {
  name "Ink"
  alias editor reporter
  tags human reporter
  description "Sleeves rolled, pencil behind each ear, and a third one lost somewhere in her hair."
  in clarion-office
  when talk {
    say "I print what people can prove. So most days, the weather."
  }
  when craft item=photograph {
    say "Hold that up to the light. Oh. *Oh.* Hold the front page."
  }
}

scene voss-talk {
  with ink
  topic "Edmund Voss"
  do {
    say "Councilman, widower, Harbour Club. He lives at the top of the Meridian, on a floor that is not on the plans. There was a letter once, they say. Nobody ever saw it. I would have given a year's pay."
  }
}

scene lift-talk {
  with ink
  topic "the thirteenth floor"
  do {
    say "Take the lift from up there, press the wrong button, and you come out among the stars. The bellboy swears to it. I ran it on page nine, under the horoscopes."
  }
}

character mabel {
  name "Mabel"
  alias waitress
  tags human
  description "She has called everyone *honey* for thirty years, and meant it about twice a week."
  in diner
  when talk {
    if "actor.composure < 15 or actor.health < 15" {
      say "Honey, you look like the weather. On the house."
      heal actor composure=6
      heal actor health=6
      describe "The coffee is dreadful, and does you a great deal of good." to=actor
    }
    else { say "Coffee, honey? Or are you just here to drip?" }
  }
}

scene augie-talk {
  with mabel
  topic "Augie Lamb"
  do {
    say "Pie on Mondays, and always paid. He said he kept other people's troubles in a drawer, and slept fine. He had that camera put in last month, so I do not think he slept so fine."
  }
}

character councilman-voss {
  name "Councilman Voss"
  alias voss councilman edmund
  tags human politician
  description "Silver hair, a silk robe, and a handshake kept in a drawer until needed. One of his cuffs is fastened with a pin."
  in penthouse
  stats physical=30 mental=50 social=55 mental.resistance=40 social.resistance=45
  skills deduction=30 pressure=35
  contests mental social
  when time at=6 {
    if "region.memory.voss-held" {
      set region.memory.voss-held #null
      move self to=penthouse
    }
  }
  when enter once=actor {
    if "not region.memory.voss-held" { say "You are dripping on a very old carpet. Do go on." }
  }
  when talk {
    if "region.memory.voss-held" { say "My lawyers will be here by six. They always are." }
    else { say "Poor Lamb. A robbery, I read. I do hope that somebody is looking into it. Somebody else." }
  }
  when hear match="cufflink, letter, lamb" { emote "touches the pin at his cuff." }
  when conflict kind=social { say "I have argued with better people than you, before breakfast." }
  when conflict kind=mental { say "A theory! How delightful. Sit. Not there." }
  when defeat {
    say "Do you know what it costs, being afraid of a drawer? Give me the pen. I should like it to be well written."
    if "not (actor.has(confession) or actor.memory.gave-confession)" { create confession in=actor }
  }
  when victory { say "Do take an umbrella. They are for guests." }
}
```
