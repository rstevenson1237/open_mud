# Gothic horror

Rules that any haunted house can use, by putting `uses gothic-horror` in its
pack. Skills are matched with those of other genres by their family. Dread is
harm to composure, and needs no rules of its own.

```kdl
pack gothic-horror version="0.1.0" format=1 library=#true
```

## Body

```kdl
skill sabres {
  name "Sabres"
  description "Taken down from the wall, and still sharp."
  stat physical.finesse
  family melee
  attack "lunges at"
}

skill pistols {
  name "Pistols"
  description "One shot, and then a long time to think."
  stat physical.finesse
  family ranged
  attack "fires a pistol at"
}

skill flight {
  name "Flight"
  description "Leaving quickly, in unsuitable shoes."
  stat physical.resistance
  family athletics
}
```

## Mind

```kdl
skill forbidden-lore {
  name "Forbidden Lore"
  description "Reading the book, and closing it in time."
  stat mental.power
  family lore
  attack "recites an old verse at"
}

skill vigilance {
  name "Vigilance"
  description "Noticing which portrait has moved."
  stat mental.finesse
  family perception
}

skill apothecary {
  name "Apothecary"
  description "Knowing the dose that helps from the dose that does not."
  stat mental.finesse
  family craft
}

skill moorcraft {
  name "Moorcraft"
  description "Finding the path in fog, and staying on it."
  stat mental.resistance
  family navigation
}
```

## Company

```kdl
skill sympathy {
  name "Sympathy"
  description "Sitting beside a sorrow until it speaks."
  stat social.finesse
  family persuasion
  attack "speaks gently to"
}

skill authority {
  name "Authority"
  description "The voice that servants, dogs and some spirits obey."
  stat social.power
  family leadership
  attack "commands"
}

skill pretence {
  name "Pretence"
  description "Smiling through dinner as if you had seen nothing."
  stat social.resistance
  family deception
  attack "deceives"
}
```
