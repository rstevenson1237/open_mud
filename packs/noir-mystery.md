# Noir mystery

Rules that any rain-soaked city can use, by putting `uses noir-mystery` in its
pack. Skills are matched with those of other genres by their family, so somebody
who reads instruments on a space station also notices a dropped cufflink.

```kdl
pack noir-mystery version="0.1.0" format=1 library=#true
```

## Body

```kdl
skill fisticuffs {
  name "Fisticuffs"
  description "Settling it in the alley."
  stat physical.power
  family melee
  attack "throws a punch at"
}

skill marksmanship {
  name "Marksmanship"
  description "Hitting the hat and missing the head."
  stat physical.finesse
  family ranged
  attack "takes a shot at"
}

skill legwork {
  name "Legwork"
  description "Stairs, fire escapes, and knocking on every door in the street."
  stat physical.resistance
  family athletics
}
```

## Mind

```kdl
skill deduction {
  name "Deduction"
  description "Putting the pieces in the only order that fits."
  stat mental.power
  family lore
  attack "lays out the facts for"
}

skill observation {
  name "Observation"
  description "Seeing what everybody else walked past."
  stat mental.finesse
  family perception
}

skill tradecraft {
  name "Tradecraft"
  description "Darkrooms, door locks and telephone wires."
  stat mental.finesse
  family craft
}

skill city-sense {
  name "City Sense"
  description "Knowing which street to take, and which to leave alone."
  stat mental.resistance
  family navigation
}
```

## Company

```kdl
skill charm {
  name "Charm"
  description "Getting people to tell you what they swore they never would."
  stat social.finesse
  family persuasion
  attack "turns the charm on"
}

skill pressure {
  name "Pressure"
  description "Standing very still until somebody else talks."
  stat social.power
  family leadership
  attack "leans on"
}

skill poker-face {
  name "Poker Face"
  description "Giving nothing away, and charging for it."
  stat social.resistance
  family deception
  attack "stares down"
}
```
