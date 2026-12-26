# Space opera

Rules that any spacefaring region can use, by putting `uses space-opera` in its
pack. Skills are matched with those of other genres by their family, so a
swordfighter from a fantasy town finds that shock batons come naturally.

```kdl
pack space-opera version="0.1.0" format=1 library=#true
```

## Body

```kdl
skill batons {
  name "Shock Batons"
  description "Short, humming, and legal on most stations."
  stat physical.finesse
  family melee
  attack "jabs a baton at"
}

skill blasters {
  name "Blasters"
  description "Point the warm end away."
  stat physical.finesse
  family ranged
  attack "fires at"
}

skill freefall {
  name "Freefall"
  description "Moving well where nothing is down."
  stat physical.power
  family athletics
  attack "launches bodily at"
}
```

## Mind

```kdl
skill gambits {
  name "Gambits"
  description "Star chess, long odds, and seeing five moves ahead."
  stat mental.power
  family lore
  attack "springs a gambit on"
}

skill scanning {
  name "Scanning"
  description "Reading what the instruments leave out."
  stat mental.finesse
  family perception
}

skill systems {
  name "Systems"
  description "Building, mending and persuading machines."
  stat mental.finesse
  family craft
}

skill piloting {
  name "Piloting"
  description "Knowing where you are, and where you will be."
  stat mental.resistance
  family navigation
}
```

## Company

```kdl
skill diplomacy {
  name "Diplomacy"
  description "Finding the words that both sides can sign."
  stat social.finesse
  family persuasion
  attack "makes an offer to"
}

skill command {
  name "Command"
  description "Being listened to."
  stat social.power
  family leadership
  attack "gives an order to"
}

skill bluffing {
  name "Bluffing"
  description "Selling a certainty you do not have."
  stat social.resistance
  family deception
  attack "bluffs"
}
```
