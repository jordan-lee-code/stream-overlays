"""Chat commands ready to use. Those that need nothing from you are on. Those that need a link or a few words of yours are
off, and say so in square brackets until you fill them in. None uses a word the song bot or an overlay answers to."""

STREAM, FUN, TOGETHER, COUNTS, YOURS = "About the stream", "Fun", "Looking after each other", "Counters", "Your links and details"


VARS = "Variables and counters"
QUOTES = "Quote book"
VERSION = 3                  # raised when commands are added, so that only the new ones reach an app already stocked


# Those that answer the person who asked come as replies to their message. The rest are for everybody, and are just said.
REPLIES = ("!uptime", "!game", "!title", "!followage", "!time", "!date", "!viewers", "!commands", "!8ball", "!rate", "!fortune",
           "!lurk", "!unlurk", "!goodnight", "!deathcount", "!score", "!today", "!jarcount", "!quote", "!addquote", "!delquote",
           "!settoday")


def row(group, name, reply, on=True, access="everyone", cooldown=10, since=1):
    how = "reply" if name in REPLIES or group == "Your links and details" else "say"
    return {"name": name, "reply": reply, "access": access, "cooldown": cooldown, "on": on, "group": group, "since": since, "how": how}


COMMANDS = (
    row(STREAM, "!uptime", "{if:{uptime}|{channel} has been live for {uptime}.|{channel} is not live right now.}"),
    row(STREAM, "!game", "{channel} is in {or:{game}|a mystery category}."),
    row(STREAM, "!title", "{or:{title}|There is no title just now.}"),
    row(STREAM, "!followage", "{if:{followage}|{user} has been following for {followage}.|{user}, you are not following yet.}"),
    row(STREAM, "!time", "It is {time} where {channel} is."),
    row(STREAM, "!date", "It is {date} where {channel} is."),
    row(STREAM, "!viewers", "{if:{viewers}|{viewers} lovely people are watching.|Nobody is counting while we are offline.}", on=False),
    row(STREAM, "!commands", "Try: {commands}", cooldown=30),

    row(FUN, "!hug", "{user} gives {target} a big warm hug."),
    row(FUN, "!highfive", "{user} high fives {target}!"),
    row(FUN, "!boop", "{user} boops {target} on the nose. Boop!"),
    row(FUN, "!pat", "{user} gives {target} a gentle pat on the head."),
    row(FUN, "!wave", "{user} waves at {target}."),
    row(FUN, "!love", "{user} and {target} are {number:1-100}% compatible."),
    row(FUN, "!8ball", "{if:{arg}|{random:Yes, definitely.|It looks good.|Ask again later.|I would not count on it.|My sources say no.|Without a doubt.|Hard to say.|Signs point to yes.}|{user}, ask me a question after !8ball.}"),
    row(FUN, "!coin", "{user} flips a coin: {random:heads|tails}."),
    row(FUN, "!dice", "{user} rolls a {number:1-6}."),
    row(FUN, "!d20", "{user} rolls a d20: {number:1-20}."),
    row(FUN, "!rps", "{channel}'s bot throws {random:rock|paper|scissors}!"),
    row(FUN, "!rate", "I rate {or:{arg}|{user}} a solid {number:6-10} out of 10."),
    row(FUN, "!gg", "GG! Well played, everyone."),
    row(FUN, "!rip", "F in chat for {target}."),
    row(FUN, "!fortune", "{user}: {random:Something lovely is on its way.|A snack is in your near future.|You will find what you lost.|An old friend is thinking of you.|Your next try is the one.|Rest is going to help more than you think.}"),
    row(FUN, "!compliment", "{target}, {random:you make this place better.|you have excellent taste in streams.|your kindness shows.|chat is lucky to have you.|you are doing better than you think.}"),
    row(FUN, "!joke", "{random:Why did the scarecrow win an award? They were outstanding in their field.|I told my computer I needed a break, and it said no problem, it would go to sleep.|What do you call a fake noodle? An impasta.|Why do bees have sticky hair? Because they use honeycombs.|I would tell you a joke about UDP, but you might not get it.|What did the ocean say to the beach? Nothing, it just waved.}", cooldown=30),
    row(FUN, "!fact", "{random:Octopuses have three hearts.|Honey can keep for thousands of years.|A group of flamingos is called a flamboyance.|Sea otters hold hands while they sleep.|Bananas are berries, and strawberries are not.|Wombats make cube shaped droppings.}", cooldown=30),

    row(TOGETHER, "!lurk", "Enjoy your lurk, {user}. Thank you for keeping us company."),
    row(TOGETHER, "!unlurk", "Welcome back, {user}!"),
    row(TOGETHER, "!welcome", "Welcome in, {target}! Make yourself comfy."),
    row(TOGETHER, "!goodnight", "Goodnight {user}, sleep well."),
    row(TOGETHER, "!hydrate", "Water break! Go on, {channel}, and you too, chat.", cooldown=60),
    row(TOGETHER, "!stretch", "Time to stretch: shoulders back, wrists out, look somewhere far away.", cooldown=60),
    row(TOGETHER, "!posture", "Posture check! Unclench your jaw while you are at it.", cooldown=60),
    row(TOGETHER, "!breathe", "Breathe in for four, hold for four, out for six. You are doing fine.", cooldown=30),
    row(TOGETHER, "!selfcare", "{random:Have you eaten today?|When did you last drink some water?|It is all right to take a break.|Be as kind to yourself as you would be to a friend.}", cooldown=30),

    row(COUNTS, "!deaths", "{channel} has met an untimely end {count} times.", access="mod", cooldown=0),
    row(COUNTS, "!wins", "That is win number {count}!", access="mod", cooldown=0),
    row(COUNTS, "!fails", "Fail number {count}. We believe in you.", access="mod", cooldown=0),
    row(COUNTS, "!oops", "That is {count} oopsies so far.", access="mod", cooldown=0),

    # Samples of variables: several commands sharing one counter or one piece of text.
    row(VARS, "!died", "Ouch. That is death number {add:deaths}.", access="mod", cooldown=0, since=2),
    row(VARS, "!deathundo", "Taken back. Deaths: {sub:deaths}.", access="mod", cooldown=0, since=2),
    row(VARS, "!deathcount", "{channel} has died {or:{var:deaths}|0} times.", since=2),
    row(VARS, "!deathreset", "{reset:deaths}Deaths are back to nought.", access="mod", cooldown=0, since=2),
    row(VARS, "!win", "A win! That makes {add:victories}.", access="mod", cooldown=0, since=2),
    row(VARS, "!loss", "Next time. Losses: {add:losses}.", access="mod", cooldown=0, since=2),
    row(VARS, "!score", "Wins {or:{var:victories}|0}, losses {or:{var:losses}|0}.", since=2),
    row(VARS, "!scorereset", "{reset:victories}{reset:losses}A fresh scoreboard.", access="mod", cooldown=0, since=2),
    row(VARS, "!settoday", "{if:{arg}|{set:today|{arg}}Today's plan is set.|Type the plan after !settoday.}", access="mod", cooldown=0, since=2),
    row(VARS, "!today", "{if:{var:today}|Today: {var:today}|Nothing has been planned yet.}", since=2),
    row(VARS, "!bonk", "{user} bonks {target}. That makes {add:bonks} bonks so far.", since=2),
    row(VARS, "!jar", "{if:{arg}|{arg} coins|A coin} into the jar, which now holds {add:jar|{or:{arg}|1}}.", access="mod", cooldown=0, since=2),
    row(VARS, "!jarcount", "The jar holds {or:{var:jar}|0}.", since=2),

    row(QUOTES, "!quote", "{or:{quote:{arg}}|No quote like that yet.}", since=3),
    row(QUOTES, "!addquote", "{if:{arg}|Saved as quote number {addquote:{arg}}.|Type the quote after !addquote.}", access="mod", cooldown=0, since=3),
    row(QUOTES, "!delquote", "{if:{delquote:{arg}}|Quote removed.|Say which number, such as !delquote 3.}", access="mod", cooldown=0, since=3),

    row(YOURS, "!discord", "Come and chat with us on Discord: [your Discord link]", on=False),
    row(YOURS, "!socials", "Find {channel} here: [your links]", on=False),
    row(YOURS, "!youtube", "{channel} on YouTube: [your YouTube link]", on=False),
    row(YOURS, "!tiktok", "{channel} on TikTok: [your TikTok link]", on=False),
    row(YOURS, "!instagram", "{channel} on Instagram: [your Instagram link]", on=False),
    row(YOURS, "!bluesky", "{channel} on Bluesky: [your Bluesky link]", on=False),
    row(YOURS, "!kofi", "If you would like to support the stream: [your Ko-fi link]", on=False),
    row(YOURS, "!merch", "Merch lives here: [your shop link]", on=False),
    row(YOURS, "!schedule", "{channel} streams [your days and times].", on=False),
    row(YOURS, "!specs", "{channel}'s setup: [your PC and gear].", on=False),
    row(YOURS, "!rules", "Be kind, no spoilers, and [your other rules].", on=False),
    row(YOURS, "!about", "[a few words about you and the stream]", on=False),
)

UNFILLED = "[your", "[a few words"
