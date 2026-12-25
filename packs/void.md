# The Void

Region 0. Everyone starts here, and every public region can be reached from
here. It has no locations, only a shared chat.

```kdl
pack void version="0.1.0" format=1

region void {
  name "The Void"
  genre none
  visibility public
  art """
        .           *                .
             .              .
    *                  .                 *
           .    ( you are here )    .
      .                 .          .
             *                 .
    """ alt="A scatter of stars. In the middle are the words: you are here."
  description """
    There is no floor here and no need for one. [Soft light]{.starlight} drifts past without a source, and every voice sounds close. This is the place *between* places.
    """
}

style starlight {
  color violet
  effect glow
}
```
