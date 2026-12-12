"""PlusPoints in the stream title, the "PP: 12/50" many streamers keep there. Only that one part of the title is ever
rewritten, so the rest of what was typed is left as it was."""
import re

LONGEST = 140           # what Twitch allows in a title
MOST = 999999
FOUND = re.compile(r"\bPP\s*:?\s*(\d{1,6})\s*/\s*(\d{1,6})", re.IGNORECASE)


def find(title):
    """The count in a title as {"current", "goal"}, or None when there is not one."""
    match = FOUND.search(str(title or ""))
    return {"current": int(match.group(1)), "goal": int(match.group(2))} if match else None


def whole(value, what, least):
    if isinstance(value, bool) or not isinstance(value, int) or not least <= value <= MOST:
        raise ValueError(f"{what} needs a whole number from {least} to {MOST}.")
    return value


def write(title, current, goal):
    """The title with its count set, put on the end if it had none."""
    shown = f"PP: {whole(current, 'The points so far', 0)}/{whole(goal, 'The goal', 1)}"
    title = " ".join(str(title or "").split())
    found = FOUND.search(title)
    made = title[:found.start()] + shown + title[found.end():] if found else (title + " | " if title else "") + shown
    if len(made) > LONGEST:
        raise ValueError(f"That would make the title longer than the {LONGEST} characters Twitch allows.")
    return made


def change(title, current=None, goal=None, add=None):
    """The title after setting the count, or after adding to it (never below nothing)."""
    now = find(title)
    if add is not None:
        if not now:
            raise ValueError("Set a goal first, and then points can be added.")
        current = max(0, now["current"] + whole(add, "What to add", -MOST))
        goal = now["goal"] if goal is None else goal
    return write(title, current, goal)
