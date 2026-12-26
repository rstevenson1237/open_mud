# Fair

A region for testing plain English. Its names overlap on purpose.

```kdl
pack fair version="0.1.0" format=1
region fair { name "Fair"; genre fantasy; visibility public; entrance green }
location green {
  name "The Green"
  description "Grass and bunting."
  exit north to=tent
  exit east to=pond
}
location tent { name "The Tent"; description "Canvas."; exit south to=green }
location pond { name "The Duck Pond"; description "Ducks."; exit west to=green }
item red-ball { name "Red Ball"; description "Red."; in green }
item blue-ball { name "Blue Ball"; description "Blue."; in green }
item anchor-sign { name "Rope and Anchor Sign"; alias sign; description "From an inn."; in green }
item pie-one { name "Apple Pie"; description "Warm."; in green }
item pie-two { name "Apple Pie"; description "Warm."; in green }
item stage-block { name "Stage"; fixed; description "Planks."; in green }
character ann-baker { name "Ann Baker"; alias ann; description "Floury."; in green; when give { say "Thank you." } }
character ann-fisher { name "Ann Fisher"; alias ann; description "Damp."; in green }
character tom { name "Tom"; description "Bored."; in green; when give { say "Ta." } }
```
