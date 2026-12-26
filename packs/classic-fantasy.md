# Classic fantasy

Rules that any fantasy region can use, by putting `uses classic-fantasy` in its
pack. A skill with an `attack` can be used against somebody in a contest.

```kdl
pack classic-fantasy version="0.1.0" format=1 library=#true
```

## Body

```kdl
skill swords {
  name "Swords"
  stat physical.finesse
  family melee
  attack "cuts at"
}

skill brawling {
  name "Brawling"
  stat physical.power
  family melee
  attack "swings at"
}
```

## Mind

```kdl
skill riddles {
  name "Riddles"
  stat mental.power
  family lore
  attack "poses a riddle to"
}

skill searching {
  name "Searching"
  stat mental.finesse
  family perception
}

skill tinkering {
  name "Tinkering"
  stat mental.finesse
  family craft
}
```

## Company

```kdl
skill persuasion {
  name "Persuasion"
  stat social.finesse
  family persuasion
  attack "reasons with"
}

skill intimidation {
  name "Intimidation"
  stat social.power
  family leadership
  attack "leans on"
}
```
