# Model types

Every model has a **type** (vehicle, engine, character, prop, building …). A type file holds what is true for that kind
of model in any project: how to spec it, shape and paint rules, mount points, common mistakes, and **its own verdicts**.
Projects choose which types they use; not every project needs every type.

## At the start of every modelling session
1. **The person names the type** → use it.
2. **Not named** → pick it from the project's type list when it's obvious, and say which one you picked.
3. **No type fits** → create one: copy the template below to `types/<type>.md`, add it to the project's type list, and
   tell the person you made a new type.
4. Read the type file **and** the project's rules for that type before modelling.
5. **Quick path:** a type file with a *Quick path* section (the few rules from the style guide, references.md and the
   type's verdicts that decide this kind of model) lets a repeat model skip the general docs; see SKILL.md. Write one
   once a type has an approved model and the project has a short template for it. Keep it to ~15 lines and update it
   when a verdict changes a rule (the full docs stay the source; the quick path is their digest).

## Three levels of feedback
| Level | Where | What goes there |
|---|---|---|
| General | `style-guide.md` (rules), `feedback-log.md` (history) | Craft that holds for any model: scale, depth, colour, noise, references |
| Type | `types/<type>.md` → *Rules* and *Verdicts* | What holds for this kind of model in any project (cabin proportions for a vehicle, base + head for a turret) |
| Project | the project section in the game's repo (from [../templates/project-section.md](../templates/project-section.md)) | This game's facts and taste for a type (marker indices, flat roofs for building, this palette) |

One verdict can feed several levels: log it where it belongs and turn the lesson into a rule at the most general level
that is still true. When unsure, keep it at the narrower level.

## Catalogue
| Type | For |
|---|---|
| [vehicle](vehicle.md) | Vehicle bodies: cars, trucks, buggies, vans, tanks |
| [wheel](wheel.md) | Tyres, tracks, hover pads, running gear |
| [engine](engine.md) | Engines and similar machinery blocks |
| [weapon](weapon.md) | Ranged weapons: guns, cannons, launchers, turrets |
| [melee-weapon](melee-weapon.md) | Contact weapons: rams, saws, spikes, blades |
| [armor](armor.md) | Bolt-on plates and shields |
| [aero](aero.md) | Wings, spoilers, splitters, fins, air brakes |
| [character](character.md) | People, creatures, robots (starter) |
| [prop](prop.md) | Small world objects: crates, barrels, trees, signs, debris (starter) |
| [building](building.md) | Structures and architecture (starter) |

Add a type when a model fits none of these; a type file grows rules as its verdicts come in.

## Template (`types/<type>.md`)
```markdown
# Type: <name>
**For:** what counts as this type.

## Spec first (ask or decide)
- Real size, the gameplay camera, what it must read as, what attaches to it or what it attaches to.

## Shape
## Paint
## Mount points / markers
## Common mistakes

## Verdicts
_None yet._
