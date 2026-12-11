# How matching works, and the research behind it

The first version of What's Left ranked people by plain similarity: the more answers two people shared, the higher the score. The research on real couples says that is only partly right. Some traits should match, some should fit together like a pair of puzzle pieces, a few are dealbreakers, and some (most personality traits) barely matter at all. This note sums up what the evidence says and how each finding shapes the questions and `lib/match.js`.

## What the evidence says

### 1. Before people meet, compatibility is hard to predict. Be modest.

- **Joel, Eastwick & Finkel (2017)** gave speed-daters more than 100 trait and preference measures beforehand, then used machine learning to predict who would like whom. The model could predict how desirable each person was overall, and how picky each person was. It could not predict *unique* desire between two particular people any better than chance. ([Psychological Science](https://journals.sagepub.com/doi/abs/10.1177/0956797617714580), [APS summary](https://www.psychologicalscience.org/news/releases/romantic-matches-are-hard-to-predict.html))
- **Joel et al. (2020)** pooled 43 longitudinal datasets (11,196 couples). The strongest predictors of relationship quality were things about the relationship itself: perceived partner commitment, appreciation, sexual satisfaction, perceived partner satisfaction and conflict. Traits of each individual predicted much less, and the *combination* of two people's traits added almost nothing. ([PNAS](https://pmc.ncbi.nlm.nih.gov/articles/PMC7431040))

**What this means for us:** a questionnaire can't find "the one". It can bring together people who want compatible things and handle closeness and conflict in ways that fit. After that, the conversation does the real work. That is why What's Left makes you talk before you see anyone. It is also why we show reasons and "worth talking about" points instead of claiming a precise percentage means anything on its own.

### 2. Match on values and life plans, not personality.

- **Luo & Klohnen (2005)**, 291 newlywed couples: spouses were strongly alike on attitudes and values but barely alike on personality. ([summary](https://www.sciencedaily.com/releases/2005/02/050213191438.htm), [paper](https://typeset.io/pdf/assortative-mating-and-marital-quality-in-newlyweds-a-couple-4188x49r3v.pdf))
- **Alford et al. (2011)**, over 5,000 US couples: political attitudes were among the most strongly shared of all traits measured, far more than personality or physical traits. The similarity comes mostly from choosing a partner, not from becoming alike later. ([Journal of Politics, PDF](https://Www.Gwern.net/doc/sociology/2011-alford.pdf), [summary](https://www.sciencedaily.com/releases/2011/05/110510151221.htm))
- **Dyrenforth et al. (2010)**, three large national samples: personality similarity explained less than 0.5% of relationship satisfaction. A person's own traits mattered more, and so did their partner's traits, especially agreeableness, conscientiousness and emotional stability. ([JPSP](https://pubmed.ncbi.nlm.nih.gov/20718544/))
- **Montoya, Horton & Kirchner (2008)**, meta-analysis of 313 studies: actual similarity predicts attraction when people first meet, but not in established relationships. *Perceived* similarity matters at every stage. ([J. Social & Personal Relationships](https://journals.sagepub.com/doi/10.1177/0265407512452989))

**What this means for us:** values, politics and what you want from dating get the most weight. Faith and age aren't asked: everyone using the app is Christian and under thirty, so those questions wouldn't tell anyone apart. Nobody has children yet, but whether they want them someday still differs, so that question stays. Interests and day-to-day personality questions get less weight than before.

### 3. A few things work best as complements.

- **Dryer & Horowitz (1997)**: people were most satisfied with partners whose dominance *complemented* their own (one more assertive, one more easy-going), while warmth worked best when it matched. This is the interpersonal complementarity idea. ([paper](https://typeset.io/pdf/when-do-opposites-attract-interpersonal-complementarity-h2oyne7ca2.pdf), [overview](https://Www.wikipedia.org/wiki/Interpersonal_complementarity_hypothesis))

**What this means for us:** the "who makes the plans" question scores best when one person likes to lead and the other likes to follow, or when both sit in the middle. Two people who both insist on leading, or both refuse to, score lowest.

### 4. How you fight matters more than whether you fight.

- **Gottman** describes three stable conflict styles: validating (calm, listening), volatile (heated but engaged) and avoiding (letting things go). Each can work when *both* partners share it. ([Gottman Institute](https://www.gottman.com/blog/the-5-couple-types/))
- **Busby & Holman (2009)** found that mismatched styles do worse, with the volatile and avoiding mix the most problematic. Couples with a validating style did best. ([BYU ScholarsArchive](https://scholarsarchive.byu.edu/facpub/4606))
- **Schrodt, Witt & Shimkowski (2014)**, meta-analysis of 74 studies (14,255 people): the demand-withdraw pattern, where one partner pushes to talk while the other pulls away, is consistently linked to lower satisfaction (r ≈ .36), whichever partner plays which role. ([Communication Monographs](https://informahealthcare.com/doi/full/10.1080/03637751.2013.813632), [summary](https://www.sciencedaily.com/releases/2014/08/140804122903.htm))

**What this means for us:** the conflict-style question uses a pairing table, not similarity. Calm fits any style, two heated people or two avoiders are fine, and heated with avoiding scores lowest. The "after an argument" question penalises "space first" paired with "talk right away", which is demand-withdraw in the making.

### 5. Attachment: watch the anxious and avoidant pairing.

- **Kirkpatrick & Davis (1994)** followed couples for three years. Attachment styles weren't paired at random, Anxious women with avoidant men formed relationships that both partners rated poorly, although those relationships were surprisingly stable. Staying together isn't the same as being happy together. ([JPSP abstract](https://www.proquest.com/docview/614390240))
- **Feeney (1994)** found that one partner's attachment anxiety combined with the other's avoidance went with lower satisfaction. ([review, PDF](https://psyc.umd.edu/sites/psyc.umd.edu/files/MCFDL%20Publications/Attachment%20and%20Close%20Relationships-%20An%20Individual-Difference%20Perspective.pdf))

**What this means for us:** two questions measure anxiety ("they go quiet for a day") and avoidance ("leaning on a partner feels…"). They are scored together. A secure person fits anyone; the anxious-with-avoidant cross is penalised most, and two very anxious people a little.

### 6. Dealbreakers weigh more than dealmakers.

- **Jonason et al. (2015)**, six studies: people weigh a dealbreaker more heavily than an equally sized dealmaker, and they apply more dealbreakers to long-term relationships. ([PSPB](https://ink.library.smu.edu.sg/soss_research/1771/), [summary](https://www.psypost.org/psychologists-discover-common-relationship-dealbreakers/))

**What this means for us:** two questions are dealbreakers: relationship intent and wanting children someday. A clear clash (serious vs casual; yes vs no on kids) multiplies the whole score by 0.4. The person sinks down the list, but isn't hidden: people change their minds, and our questions are blunt.

### 7. Lifestyle gaps that predict trouble.

- **Homish & Leonard (2007)**, 634 newlywed couples: a bigger gap in heavy drinking between spouses predicted lower satisfaction, even after controlling for each person's own drinking. Couples where only one partner drank heavily divorced more often than couples who drank alike. ([PubMed](https://pubmed.ncbi.nlm.nih.gov/17295562/), [APA Monitor](https://www.apa.org/monitor/apr07/differences), [RIA summary](https://www.buffalo.edu/content/dam/www/ria/PDFs/ES12-MarriageandDrinking.pdf))

**What this means for us:** drinking is now a question, scored by closeness and weighted above other lifestyle items. Money, tidiness, sleep rhythm and social energy are also scored by closeness at a lower weight.

### 8. Beliefs about relationships, and doing new things together.

- **Knee (1998)**: people who see relationships as *built* (growth beliefs) work through problems and date one person for longer. People who see them as *meant to be* (destiny beliefs) tend to leave when problems appear. ([later review citing Knee](https://pmc.ncbi.nlm.nih.gov/articles/PMC6180666), [Oxford Handbook chapter](https://academic.oup.com/edited-volume/38162/chapter-abstract/332982681))
- **Aron et al. (2000)** and later work: couples who do new and exciting things together feel closer and more satisfied (self-expansion). ([BPS Research Digest](https://bps.org.uk/research-digest/try-something-new-together-research-shows-engaging-self-expanding-activities), [Muise et al. 2019](https://pubmed.ncbi.nlm.nih.gov/30265020/))

**What this means for us:** "Good relationships are mostly built / meant to be / a bit of both" scores two growth-minded people highest and a growth-destiny pair lowest. Two people who both love trying new things aren't penalised for having different favourite topics, since each brings something new to the other.

## The model in `lib/match.js`

Ten questions are asked at sign-up, so everyone gets a sensible five from day one: intent, children, core value, conflict style, who leads, novelty, social energy, body clock, Saturdays and favourite topic. The other 30 arrive one a day. The heavier, research-backed daily questions are attachment, making up, drinking, politics, relationship beliefs, roles at home, money, ambition, commitment pace and where to live. They are spread between lighter ones (pets, holidays, first dates, food, phones). The lighter ones are mostly there to start conversations, so they carry little weight.

Each question declares a rule:

| Rule | Used for | How it scores |
| --- | --- | --- |
| `same` | core value, Saturday, topic, humour, first date, holiday, honesty, restaurant, celebrating good news, what matters most | 1 if identical, else 0 (topic gets 0.6 when both are novelty-seekers) |
| `near` | drinking, money, tidiness, sleep, social energy, texting, calls, space, affection, family, novelty, phone habits, activity, commitment pace, apologising, ambition, friends' role, planning ahead | 1 minus the distance on the 5-point scale |
| `matrix` | intent, children, conflict style, making up, politics, relationship beliefs, roles at home, where to live, pets | a symmetric table of how well each pair of answers fits |
| `complement` | who leads plans | best when the two answers balance out |
| `attachment` | worry and leaning | anxiety × avoidance cross-penalty |

`score = weighted average of the fits × 0.4 for each dealbreaker clash`, from 0 to 100. Only questions both people have answered count, so scores shift every day as new answers come in.

Weights: intent and children 3; core value and conflict style 2; leading, novelty, making up, politics, drinking, relationship beliefs and roles at home 1.5; the two attachment questions, money, ambition and commitment pace 1.25; conversation starters (pets, holiday, calls, honesty, friends, good news) 0.75, and first date and restaurant 0.5; everything else 1.

Roles at home and ambition are attitude and life-goal questions, and couples are most alike on exactly those (Luo & Klohnen; Alford et al.), so they are scored for closeness.

Each match also returns:
- **Why you matched**: up to four of the strongest fits, shown on their profile and in the chat intro.
- **Worth talking about**: clear clashes, shown softly. They are prompts for conversation, not warnings.

## What we deliberately don't do

- **No personality "partner effects".** Dyrenforth et al. show agreeable and emotionally stable partners make people happier. Scoring that would just push everyone towards the same few people, which Joel et al. (2017) show is what such models end up predicting. Everyone deserves five matches.
- **No looks, age, height or income.** That's the whole point of the app.
- **No claim of precision.** A percentage helps rank five people. It can't tell you whether you'll click. Only talking can.
