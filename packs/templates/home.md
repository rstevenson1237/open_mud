# Home

Every new home starts as a copy of this file, with its own id in place of
"home-template". Its owner can change anything in it.

```kdl
pack home-template version="0.1.0" format=1 {
  uses classic-fantasy
}

region home-template {
  name "Home"
  visibility private
  entrance hearth
  description "A small pocket of the world that belongs to you."
}

location hearth {
  name "The Hearth"
  description """
    A bare room with a warm floor. It has the patient look of a place *waiting to be told what it is*.
    """
  exit void to=void
}
```
