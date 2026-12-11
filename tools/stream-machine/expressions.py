"""The little language a chat bot reply is written in: {user}, {random:a|b|c}, {number:1-20}, {if:{arg}|yes|no} and so on,
which can sit inside one another.

Only the reply the streamer wrote is read for these. Whatever fills a blank, a viewer's name or the words they typed, goes in
as plain words and is never read again, so nobody in chat can make the bot work something out for them."""
import datetime
import random
import re

# What the builder offers, with what each is for. Those taking something after a colon say what.
BLANKS = (("user", "Who used the command"), ("target", "Who they named, or \"chat\" if nobody"), ("arg", "Everything they typed after the command"),
          ("count", "How many times this command has been used"), ("channel", "Your channel name"), ("uptime", "How long you have been live, or nothing"),
          ("game", "The game or category you are in"), ("title", "Your stream title"), ("viewers", "How many are watching, or nothing"),
          ("followage", "How long they have followed, or nothing"), ("time", "The time where you are"), ("date", "Today's date"),
          ("commands", "The commands anyone can use"))
FUNCTIONS = (("random", "One of several, at random: {random:yes|no|maybe}"), ("number", "A number in a range: {number:1-20}"),
             ("if", "One thing if there is something, another if not: {if:{arg}|You said {arg}|Say something}"),
             ("or", "The first that is not empty: {or:{arg}|nothing much}"), ("until", "Days until a date: {until:2026-12-25}"),
             ("var", "What a variable holds, or nothing: {var:deaths}"), ("add", "Add to a counter and say the new total: {add:deaths} or {add:jar|5}"),
             ("sub", "Take away from a counter and say the new total: {sub:deaths}"), ("set", "Keep words in a variable, saying nothing: {set:today|{arg}}"),
             ("reset", "Empty a variable, saying nothing: {reset:deaths}"),
             ("quote", "A quote from the book, any, by number or by a word in it: {quote:{arg}}"),
             ("addquote", "Save a quote and say its number: {addquote:{arg}}"), ("delquote", "Remove a quote by number: {delquote:{arg}}"))
ABOUT_OTHERS = ("name", "login", "team", "lastcategory")    # only a shoutout has somebody else to speak of
NAMES = {name for name, _ in BLANKS} | {name for name, _ in FUNCTIONS} | set(ABOUT_OTHERS)
TOKEN = re.compile(r"\{([a-z0-9]+)([:}])|\||\}")
DEEPEST = 6
LONGEST = 450
VARIABLE = re.compile(r"^[a-z0-9_]{1,30}$")
MOST_VARIABLES = 200
VALUE = 200                  # the longest thing a variable keeps


def amount(text, usual=1):
    found = re.match(r"^\s*([+-]?\d{1,9})\s*$", str(text))
    return int(found.group(1)) if found else usual


class Variables:
    """Named things that commands keep and share: counters, and short pieces of text. Whatever is put in one stays plain
    words, and is never read as part of a reply."""

    def __init__(self, held=None, changed=lambda held: None):
        self.held, self.changed = dict(held or {}), changed

    @staticmethod
    def name(text):
        found = str(text).strip().lower()
        return found if VARIABLE.match(found) else ""

    def get(self, name):
        return str(self.held.get(self.name(name), ""))

    def set(self, name, value):
        name, value = self.name(name), " ".join(str(value).split())[:VALUE]
        if not name or (name not in self.held and len(self.held) >= MOST_VARIABLES):
            return False
        if value:
            self.held[name] = value
        else:
            self.held.pop(name, None)
        self.changed(self.held)
        return True

    def add(self, name, by):
        """Count up or down. Something that is not a number counts from nought."""
        total = max(-10 ** 12, min(10 ** 12, amount(self.get(name), 0) + by))
        return str(total) if self.set(name, str(total)) else ""


def parse(text):
    """The reply as a list of plain words and (name, [arguments]). Anything that does not make sense stays as the words it is.

    It goes through the text once, keeping the parts that are still open, so that no reply, however muddled, takes more
    than a moment."""
    top = []
    open_parts = []                     # each is [name, [arguments], the words that opened it]

    def here():
        return open_parts[-1][1][-1] if open_parts else top
    at = plain = 0

    def take(end):
        if end > plain:
            here().append(text[plain:end])
    for found in TOKEN.finditer(text):
        token, name, ending = found.group(0), found.group(1), found.group(2)
        if name:
            if name not in NAMES or (ending == ":" and len(open_parts) >= DEEPEST):
                continue
            take(found.start())
            if ending == "}":
                here().append((name, []))
            else:
                open_parts.append([name, [[]], token])
        elif open_parts:                # a bar or a closing brace, which only mean something inside a part
            take(found.start())
            if token == "|":
                open_parts[-1][1].append([])
            else:
                closed = open_parts.pop()
                here().append((closed[0], closed[1]))
        else:
            continue
        plain = found.end()
    take(len(text))
    while open_parts:                   # never closed: it is only words, though whatever closed inside it still counts
        name, arguments, opening = open_parts.pop()
        outer = here()
        outer.append(opening)
        for index, argument in enumerate(arguments):
            if index:
                outer.append("|")
            outer.extend(argument)
    return top


def problem(template):
    """What is wrong with a reply, in words, or nothing."""
    def left(found):
        for part in found:
            if isinstance(part, str):
                for name in NAMES:
                    if "{" + name + ":" in part:
                        return "{" + name + " is not closed."
            else:
                for argument in part[1]:
                    trouble = left(argument)
                    if trouble:
                        return trouble
        return ""
    return left(parse(str(template)))


def run(parts, value, rand, today, variables, quotes):
    out = []
    for part in parts:
        if isinstance(part, str):
            out.append(part)
            continue
        name, arguments = part

        def argument(index):
            return run(arguments[index], value, rand, today, variables, quotes) if index < len(arguments) else ""
        if name == "random":
            out.append(argument(rand.randrange(len(arguments))).strip() if arguments else "")
        elif name == "number":
            found = re.match(r"^\s*(-?\d{1,9})\s*(?:-|to)\s*(-?\d{1,9})\s*$", argument(0))
            low, high = sorted(map(int, found.groups())) if found else (1, 100)
            out.append(str(rand.randint(low, high)))
        elif name == "if":
            out.append(argument(1) if argument(0).strip() else argument(2))
        elif name == "or":
            out.append(next((said for said in (argument(i) for i in range(len(arguments))) if said.strip()), ""))
        elif name == "var":
            out.append(variables.get(argument(0)))
        elif name in ("add", "sub"):
            which, by = argument(0), amount(argument(1))
            out.append(variables.add(which, by if name == "add" else -by) if which else "")
        elif name == "set":
            variables.set(argument(0), argument(1))
        elif name == "reset":
            variables.set(argument(0), "")
        elif name == "quote":
            out.append(quotes.said(argument(0), rand) if quotes else "")
        elif name == "addquote":
            out.append(quotes.add(argument(0)) if quotes else "")
        elif name == "delquote":
            out.append(quotes.remove(argument(0)) if quotes else "")
        elif name == "until":
            try:
                days = (datetime.date.fromisoformat(argument(0).strip()) - today()).days
            except ValueError:
                days = None
            out.append("?" if days is None else str(max(0, days)))
        else:
            out.append(str(value(name)))
        if sum(map(len, out)) > LONGEST * 4:
            break
    return "".join(out)


def evaluate(template, value, rand=random, today=datetime.date.today, variables=None, quotes=None):
    """A reply as it will be said. `value` is asked for each blank only when the reply comes to it. The result never starts
    like a command."""
    said = run(parse(str(template)), value, rand, today, variables if variables is not None else Variables(), quotes)
    return " ".join(said.split()).lstrip("!/.\\ ")[:LONGEST]
