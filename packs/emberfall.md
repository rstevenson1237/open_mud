# Emberfall

A small river town that makes its living from lamps. It is the first region,
and shows what plain content can do before characters and rules arrive.

Two things are hidden from the exit list. The fountain and the ledger both
hint at them.

```kdl
pack emberfall version="0.1.0" format=1

region emberfall {
  name "Emberfall"
  genre fantasy
  visibility public
  entrance gatehouse
  description "A river town of lamp makers, where the streets are never quite dark."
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
    The shelves go up further than the ladders do. Dust hangs in the light, and nobody has whispered in here for so long that the quiet has become a rule.
    """
  exit east to=market-square
}

item ledger {
  name "Harbour Ledger"
  alias ledger book
  tags paper
  description """
    Columns of dull cargo, until the last page: [Twelve crates of lamp oil, moved by night. Behind the fountain. Ask nobody.]{.ink}
    """
  in old-library
}
```

## By the river

```kdl
location river-steps {
  name "The River Steps"
  description """
    Green steps go down into slow brown water. Barges knock against the posts. The town's noise stops at the top step.
    """
  exit west to=market-square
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
}
```
