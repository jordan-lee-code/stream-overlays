"""What the blocked words start as, so that nobody has to sit and think of every slur before reading messages aloud. It is
only a start: the streamer can add to it and take from it on the Text to speech page."""
WORDS = """
nigger,nigga,niglet,negro,coon,darkie,darky,jigaboo,golliwog,wog,porch monkey,nig nog,paki,raghead,towelhead,
chink,gook,ching chong,spic,wetback,beaner,kike,yid,heeb,gyppo,gypo,pikey,redskin,squaw,abo,boong,
faggot,fag,faggy,dyke,poofter,batty boy,tranny,shemale,troon,ladyboy,
retard,retarded,spastic,spaz,mong,mongoloid,midget,
cunt,cunty,motherfucker,mother fucker,cocksucker,whore,slut,slutty,cum dumpster,
rape,raped,raping,rapist,molest,molester,pedo,paedo,pedophile,paedophile,child porn,bestiality,incest,
kill yourself,kill urself,kys,neck yourself,hang yourself,
heil hitler,sieg heil,white power,gas the jews
"""
WORDS = ", ".join(w.strip() for w in WORDS.split(",") if w.strip())
