# kt-mcp

[🇨🇿 Česky](README.md) · **🇬🇧 English**

A self-hosted [MCP](https://modelcontextprotocol.io) server that connects an AI agent to your **kaloricketabulky.cz** food diary.

You say *"I ate 3 eggs and a banana"* — the agent searches the Czech food database, picks the right portion unit, and writes the entries into your real diary. The official app stays the source of truth, so premium features keep working.

Built and tested with **Claude** (desktop, mobile and web via a custom connector), but it speaks standard MCP over HTTPS with OAuth 2.1, so any agent that supports remote MCP servers can connect — Claude Code, Codex or ChatGPT, for example. The server speaks protocol revision **2026-07-28** (stateless requests, `server/discover`) and answers clients that still send `initialize` the old way (2025-11-25 and earlier).

> ## Unofficial, and not affiliated with Dine4Fit
>
> kaloricketabulky.cz is operated by **Dine4Fit, a.s.**, who are not involved in
> this project and do not endorse it. There is no public API; the endpoints used
> here were read out of the site's own frontend JavaScript and may change or
> break without notice.
>
> Dine4Fit's terms grant a **personal, non-commercial** licence. This software is
> published so that you can automate access to **your own account** — which is
> what that licence permits. Running it as a paid or multi-tenant service, or
> redistributing the food data it returns, is a different matter and is on you.
> The database is Dine4Fit's and is protected by EU database rights.
>
> Keep the request rate human. Don't build a competing client on it.

## What you can do with it

Once connected, food logging stops being a chore of tapping through search screens — and the diary can be read, analysed and corrected too. Some patterns that work well in practice:

- **Log by talking.** "I had a rohlík with ham and two eggs for breakfast." The agent searches, resolves natural portions (*kus (55 g)* instead of guessed grams) and logs each item under the right meal.

- **Log your favourites.** "Add my favourite sourdough bread, two slices, for breakfast." The agent finds it among your favourite foods (`list_my_foods`), picks the portion and logs it after you confirm.

- **Repeat yesterday.** "Copy yesterday's lunch to today." or "Copy all of yesterday to tomorrow."

- **Automate your routine.** You drink two coffees with milk every day — why type it? If your agent supports scheduled tasks (Claude does), tell it once: *"Every day at 9:00 log two espressos with milk."* Daily constants log themselves.

- **Photograph your plate.** Send the agent a photo of your lunch and ask what's on it. It identifies the foods, estimates real gram weights from the image, computes the calories — and logs it once you confirm. An estimate is an estimate, but for mixed plates it beats logging nothing.

- **Photograph a recipe.** Snap a recipe from a cookbook or a screenshot from the web and say *"save this as a meal"*. The agent reads the ingredients, finds each one in the database, and creates a reusable saved recipe — one entry to log next time you cook it. You can edit on the way in: *"swap the cream for white yogurt and halve the sugar."*

- **Find out what gives you the most.** "Which foods gave me the most protein this week?" The server adds up each nutrient per food exactly (a language model would slip) and never counts unknown values as zero. You can look inside a saved recipe too: "Where does the protein in my carrot cake come from?"

- **Ask how your day, week or month is going.** "How many calories and how much protein do I have left today?" "What was my average deficit over the last month?" "How is my weight trending?"

- **Correct and complete.** "That quark was 250 g, not 200." "Delete today's afternoon snack." "Log a half-hour walk." "Add a note to lunch that it was a restaurant." "Record today's weight as 81.7 kg."

- **Work out why your weight is stuck.** "My weight isn't moving, find out why and suggest changes to my goals." The agent reads your goals (`get_goals`), estimates from your diary and weight trend what your body really spends and compares it with what the site assumes (`get_energy_model`). It then proposes a concrete change (activity level, own basal, macros) and **writes it only after you agree** (`update_goals`). The `plateau_review` prompt does this in one go.

- **Track more than weight.** "Record my waist as 94 cm." "How are my waist and body fat % changing?" When the scale stands still but the waist goes down, fat is being lost even if the weight does not show it. `plateau_review` looks at the measurements by itself.

- **Ask the site for its own analysis.** "How am I meeting my goals over the last 14 days?" `get_goal_analysis` returns averages against goals, the biggest sources of protein or fat and the tips the site derived. The same goes for whether you drink enough (`get_hydration`).

- **Find a recipe by the numbers.** "Find a dinner under 500 kcal per portion with at least 35 g of protein in 30 minutes." `search_recipes` searches the public recipes, `get_recipe` shows the ingredients, steps and nutrition per portion, and `log_recipe` logs it to the diary, on any day including a future one, so it works for planning. To keep it, `save_recipe` copies it into your own recipes.

- **Find a food by its nutrients.** "Which foods have a lot of protein and under 100 kcal?" `browse_foods` filters the food table by the range of one nutrient per 100 g (and optionally a name), most used first. `search_food` only matches names.

- **Correct a recipe you already logged.** "Make that lasagne 2 portions, and leave out the cheese." `update_recipe_entry` changes the share of the recipe (`portions`, `grams` or `percent`) or single ingredients of a line that came from a recipe, and `get_recipe_entry` lists the ingredients with their amounts. The line keeps its place in the diary.

- **Compare activities, check the streak.** "Which run burns the most per minute?" `browse_activities` pages through the site's activity table with what each burns. "How long is my streak, which days did I miss this month?" `get_streak` gives the site's streak number and a calendar of the month (near the goal, over, under, empty).

- **Fix where you logged something.** "That quark belongs to breakfast, not lunch." `move_diary_entry` moves the line, with no delete and re-log.

- **Get the data into a spreadsheet.** "Export the last 30 days as CSV." Paste the result into Excel or Google Sheets.

## Tools

Tools that **change the diary** are marked ✏️. The agent should call them only after you confirm whenever anything is ambiguous; writes are never retried blindly.

### Finding and logging food

| Tool | Purpose |
|---|---|
| `search_food` | Find foods by Czech name or 13-digit EAN barcode. Returns the food id the other tools need. |
| `browse_foods` (`query`, `nutrient`, `min`, `max`, `page`, `limit`) | The food table by the range of one nutrient per 100 g (energy, protein, carbohydrate, fat, fibre), optionally with a name; most used first. Energy is in your account's unit. Entries with zeros may be incomplete: verify a pick with `get_food_nutrition`. Read-only. |
| `get_food_portions` | List a food's natural portion units (`kus (55 g)`, `velký kus (60 g)`) so "3 eggs" logs as three pieces rather than an estimated weight. |
| `get_food_nutrition` | Calories and macros for a quantity, scaled by the site itself. Read-only. |
| `log_food` ✏️ | Write an eating record into the diary. |
| `list_my_foods` | Favourite foods (`source: "favorites"`, the default) or the foods you log most often (`"frequent"`), optionally filtered by name (accents and case ignored). The id works with `get_food_portions` and `log_food`. Read-only. |
| `log_custom_food` ✏️ | Log a food **you describe yourself** with a name and energy (a restaurant dish, a value off a label), optionally with grams of nutrients. It is a one-off line: it is not added to the database or the favourites and cannot be searched later. Energy is in kcal; if your diary works in kJ the tool refuses a kcal figure and says which unit to use, so kcal is never stored as kJ. If the food exists in the database, use `search_food` and `log_food`. |
| `set_favorite_food` ✏️ | Mark (`favorite: true`) / unmark (`false`) a food as a favourite and confirm the result. Touches no entries. |

### What I ate (reading)

| Tool | Purpose |
|---|---|
| `get_day_summary` | The site's raw day totals, goals and weekly charts, passed through. Contains no individual entries. |
| `get_day_entries` | The individual entries logged on one day (foods and saved recipes), grouped by meal: name, logged quantity and nutrients (including calcium, sodium and cholesterol in mg, trans and unsaturated fats and alcohol; an unknown value is `null`, not 0); plus the day's activities and notes. Each entry carries an `entry_id`, each activity an `activity_id`, each note a `note_id`. |
| `get_diary_range` | The same for a range of days `from`–`to` (both end days included, at most **14** days). Each day is reported as filled, empty or failed to load. |
| `get_nutrient_ranking` | Rank foods by the summed amount of one nutrient (protein, energy, carbohydrate, fat, fibre, sugar, saturated fat, trans fat, salt, sodium, cholesterol, calcium, alcohol) over up to **90** days. |
| `get_day_balance` | The site's balance for one day: intake against the goal, energy spent (basal + activity), net balance, and goal-vs-actual for protein, carbohydrate, fat and more, each with its unit. |
| `get_balance_range` | The same over up to **90** days, with averages (over days where something was logged) and the number of days loaded and failed. |
| `get_weight_history` | Recorded weights for the month around a day, plus current and target weight. |
| `export_diary_csv` | Every entry over up to **31** days as CSV (dot as decimal separator, unknown value = empty cell). |

### Changing the diary

| Tool | Purpose |
|---|---|
| `update_diary_entry` ✏️ | Change the logged quantity (and optionally the unit) of one food entry. Lines logged from a recipe are changed with `update_recipe_entry`. |
| `get_recipe_entry` | The ingredients (id, logged amount in g or ml, energy) of one diary line logged from a recipe. For some recipes the site gives no such view and the call is refused. |
| `update_recipe_entry` ✏️ | Change a line logged from a recipe (saved or public), as the site's edit dialog does: either how much of the whole recipe it is now (exactly one of `portions`, `grams`, `percent`) or single ingredients (`ingredients`: a new amount in g or ml, or `remove`). The line keeps its id and meal and is read back, with the site's own label ("50%", "2 x porce"). Not both kinds of change in one call; at least one ingredient must remain. |
| `move_diary_entry` ✏️ | Move a line to another meal of the same day, to another day, or both (like dragging it on the site). The quantity does not change. The result is read back and says where the line landed. |
| `delete_diary_entry` ✏️ | Delete one entry. It first checks the entry is on that day, then re-reads the day and confirms it is gone. |
| `copy_meal` ✏️ | Copy a whole meal (e.g. yesterday's lunch) onto another day, optionally into a different meal. **Not idempotent** — a second call creates duplicates. |
| `copy_day` ✏️ | Copy every meal of a day, meal by meal into the same slots (activities and notes are not copied). On a failure it stops and says what was already copied. Not idempotent. |
| `search_activity` | Find an activity in the site's catalogue (walking, cycling, …). |
| `browse_activities` (`query`, `page`, `limit`) | The site's activity table, most used first, optionally narrowed by words of the name: category and what each activity burns, per minute for your weight and per kg per minute. The figure is the full rate; the diary credits less, because it leaves out the resting energy (about basal / 24 per hour). |
| `log_activity` ✏️ | Log an activity for a number of minutes; the site computes the energy. Supports activities measured in hours (walking, cycling and the like). |
| `delete_activity` ✏️ | Delete one activity from a day. Activities imported from a watch or phone may come back on the next sync. |
| `add_diary_note` ✏️ / `delete_diary_note` ✏️ | Add a note to a whole day or to one meal / delete it. |
| `log_weight` ✏️ | Record a body weight. The site keeps one value per date, so it replaces any existing one. |

### Favourite and regular activities, day templates

| Tool | Purpose |
|---|---|
| `list_my_activities` | Favourite activities (the default; with kcal per kg per minute and kcal per minute for your current weight) or the ones you log most often (`source: "frequent"`; the site's list stays empty until use fills it, and the shape of a non-empty list could not be checked during development). The `activity_id` works with `log_activity`. Read-only. |
| `log_custom_activity` ✏️ | Log an activity **you describe yourself** with a name, a duration in minutes and the energy burned (a class, a match). One-off, not added to the catalogue. The same energy-unit check as for a custom food. If the activity exists in the catalogue, use `search_activity` and `log_activity`, where the site computes the energy from your weight. |
| `set_favorite_activity` ✏️ | Add an activity to the favourites or remove it, and confirm the result. Diary entries are untouched. |
| `list_regular_activities` | The weekly routine: activities the site repeats on chosen weekdays. Each weekday has its own `regular_activity_id`. Read-only. |
| `add_regular_activity` ✏️ | Add an activity to the weekly routine on chosen weekdays (in minutes). This is a **standing change**: the site counts it on those weekdays from now on, so it changes the energy picture of every such day. With a flat activity allowance set (activity level above sedentary) it can count twice. The same activity is not added twice on a weekday. |
| `delete_regular_activity` ✏️ | Delete one weekday of the routine. It only accepts an id the site has just listed. Activities already logged in the diary are untouched. |
| `update_activity` ✏️ | Change the duration of a logged activity (in minutes); the site recomputes the energy. Activities measured in hours only. Activities synced from a watch or phone usually cannot be edited. |
| `list_day_templates` | Saved day templates ("My diaries"); with `template_id`, one template's contents per meal, with notes. Read-only. |
| `save_day_as_template` ✏️ | Save the foods of a chosen day as a new template (optionally with its notes). Activities cannot be saved in a template. A second call makes a second template. |
| `apply_day_template` ✏️ | Write a template into 1–7 days. Lines are **added** to the day, so using it twice, or on a day that already has food, duplicates them. The result compares the number of entries of each day before and after. |
| `delete_day_template` ✏️ | Delete a saved template. Days it was written to earlier are untouched. |

### Goals and energy estimate

| Tool | Purpose |
|---|---|
| `get_goals` | Goal (lose / maintain / gain), weight and target weight, activity level, basal metabolism and daily energy goal (the site's calculation and the user's own override), nutrient goals in grams and %, and the drinking goal. `in_use_today` shows what the diary really applies today. Warnings flag things such as macros that do not add up to the energy goal. Reads a fixed set of fields only; e-mail, password, agreements and tokens are never returned. |
| `update_goals` ✏️ | Change the goal, target weight, activity level (1; 1.2; 1.375; 1.55; 1.725; 1.9), own basal, own energy goal, nutrient goals (grams, or % for protein, carbohydrate and fat together) and the drinking goal. Only the fields passed change; `null` clears an own value. Returns before, after, what the site did not take and warnings. It never touches weight, e-mail or password. |
| `get_energy_model` (`weeks`, `to`) | Estimates what the body really spends: average intake plus the energy released by the weight trend (1 kg ≈ 7,700 kcal), set against the expenditure the site assumes. Returns the margin, a confidence (`low` / `medium` / `high`) and caveats. Today is not counted. |

### Statistics and measurements

| Tool | Purpose |
|---|---|
| `get_streak` (`month`) | The diary streak as the site shows it (the site decides what counts) and its calendar of one month: each day "on_target", "over" or "under" the energy goal, or "empty". The site's achievements are not offered: it shows them as one-time pop-ups. |
| `get_goal_analysis` (`from`, `to`, `meal`, `top_sources`) | The site's own diary analysis over up to **366** days: average daily intake against the goal for energy, protein, carbohydrate, fat (and its saturated part), fibre, salt, calcium and drinking, the biggest sources of each nutrient (foods and food groups) and the personal tips the site derived ("too little protein 3 days in a row"). `meal` narrows it to one meal. Read-only. |
| `get_hydration` (`from`, `to`) | Litres drunk per day against the day's goal (which grows with activity), with averages. A day with 0 l may just be an unlogged day, so averages are given both over all days and over days with something logged. Drinks are logged as ordinary foods (`log_food`). Read-only. |
| `list_tracked_measurements` (`from`, `to`) | The measurements tracked besides weight: waist, hips, abdomen, neck, arm, thigh, calf, forearm, chest (upper and lower), body fat %, muscle %, water %, visceral fat. Values with a `measurement_id`, the change over the period and the kinds that can be started. Read-only. |
| `add_tracked_measurement` ✏️ | Record a measured value. The site keeps one value per measurement and date, so a second write for the same day **replaces** the first. A measurement that is not tracked yet is started with the value for **today** (the site's form has no date), so a past date is refused for it. |
| `delete_tracked_measurement` ✏️ | Delete one value. It only accepts a `measurement_id` from `list_tracked_measurements`, so a weight record is never touched (the site deletes weights through the same route). Deleting a whole tracker with all its values is deliberately not possible. |

### Recipes

| Tool | Purpose |
|---|---|
| `create_meal` ✏️ | Save a recipe built from existing foods. |
| `list_my_meals` | List saved recipes with their ids and total energy. |
| `get_meal_details` | A saved recipe's ingredients with amounts and nutrition, totals for the whole recipe (not per portion), the total weight and the portion count (when the author set one). |
| `log_meal` ✏️ | Log a saved recipe into the diary as one entry: the whole recipe, or a part of it by `portions` (number of portions), `grams` (weight eaten) or `percent` (share). The site rescales the ingredients, and the result is checked against the matching share of the recipe's energy. |
| `delete_meal` ✏️ | Delete a saved recipe. |
| `update_meal` ✏️ | Rename a saved recipe, set its portion count and replace its preparation steps. Ingredients are untouched. The result is read back. |
| `change_meal_ingredients` ✏️ | Add, change or remove the ingredients of a saved recipe by food id; the site recomputes the nutrition. A food that is in the recipe more than once is refused (it is unclear which line is meant), so is adding a food that is already in it (use a change of amount), and a recipe must keep at least one ingredient. A change without a unit keeps the line's unit. Lines already logged from the recipe are not changed. |

### Public recipes

Recipes published by other users at `kaloricketabulky.cz/recepty`. These are not your saved recipes (that is `list_my_meals`).

| Tool | Purpose |
|---|---|
| `search_recipes` (`query`, `tags`, `sort`, `nutrient`, `min`, `max`, `max_preparation_minutes`, `page`, `limit`) | Search by name, tags (dinner, vegan, lactose-free, …), a range of one nutrient per 100 g and preparation time. Sorted by rating, newest or most used. Returns figures **per 100 g**, the total number of matches and the list of tags. Read-only. |
| `get_recipe` | One recipe: ingredients with amounts, steps, tags, preparation time, rating and nutrition for the whole recipe, per portion (only when the author gave a portion count) and per 100 g. It logs nothing; to eat it, use `log_recipe`, to keep it `save_recipe`. Read-only. |
| `log_recipe` ✏️ | Log a public recipe into the diary as one entry, on any day (a future one too, for planning) and in any meal: the whole recipe, or a part of it by `portions`, `grams` or `percent`, as `log_meal` does. It does what the "add to diary" button on a recipe page does; nothing is saved to your recipes. The result is checked against the energy of the ingredients. **Not idempotent.** |
| `save_recipe` ✏️ | Copy a public recipe into your saved recipes (My meals) and return the new `meal_id`, which works with `log_meal`. Refused when you already have a recipe with the same title (`allow_duplicate` overrides that). **Not idempotent.** |

### Prompts

Clients that support MCP prompts offer these as ready-made shortcuts:

| Prompt | What it does |
|---|---|
| `weekly_review` (`from`, `to` optional) | A weekly review (default: the last 7 days): average intake, energy spent and balance, protein against goal, main protein sources and weight trend. |
| `plateau_review` (`weeks` optional, 2–12, default 4) | "Why is my weight not moving?": goals, expenditure estimate, logged days and weight trend → the most likely cause → at most two concrete changes. **Changes nothing until you confirm.** |
| `log_favorite` (`food`, `amount`, `meal`, `date`) | Finds a favourite food, picks the portion and asks for confirmation before logging. |

### Examples: what you say and what the agent calls

| You say | The agent uses |
|---|---|
| "Add my favourite sourdough bread, two slices, for breakfast." | `list_my_foods` → `get_food_portions` → `log_food` |
| "Which foods gave me the most protein over the last week?" | `get_nutrient_ranking` |
| "What is my carrot cake made of, and how much protein does it have?" | `list_my_meals` → `get_meal_details` |
| "How much protein do I still need today?" | `get_day_balance` |
| "What was my average deficit over the last month, and how did my weight change?" | `get_balance_range` + `get_weight_history` |
| "Copy yesterday's lunch to today." | `copy_meal` |
| "That quark this morning was 250 g." | `get_day_entries` → `update_diary_entry` |
| "That pizza was only half, and I left out the olives." | `get_day_entries` → `get_recipe_entry` → `update_recipe_entry` (after confirming) |
| "Which activity burns the most per minute?" | `browse_activities` |
| "How long is my streak, and which days this month did I miss?" | `get_streak` |
| "Delete today's afternoon snack." | `get_day_entries` → `delete_diary_entry` (after confirmation) |
| "Log a half-hour walk." | `search_activity` → `log_activity` |
| "Note on tonight's dinner that it was a restaurant." | `add_diary_note` |
| "Record my weight as 81.7 kg." | `log_weight` |
| "Export the last 30 days as CSV." | `export_diary_csv` |
| "Give me a weekly review." | the `weekly_review` prompt |
| "What are my goals, and do the macros match the calories?" | `get_goals` |
| "My weight is stuck, find out why and suggest changes." | the `plateau_review` prompt → `get_goals` → `get_energy_model` → (after you agree) `update_goals` |
| "Set carbs to 178 g so it matches the goal." | `get_goals` → `update_goals` |
| "Change my activity level to lightly active." | `get_goals` → `update_goals` |
| "How many calories are in 150 g of skyr?" | `search_food` → `get_food_nutrition` |
| "Find a food by its barcode." | `search_food` (13-digit EAN) |
| "Log 3 eggs and 80 g of oats for breakfast." | `search_food` → `get_food_portions` → `log_food` |
| "What have I eaten today so far?" | `get_day_entries` |
| "What did I eat last week?" | `get_diary_range` (up to 14 days at a time) |
| "How am I doing against today's protein, carb and fat goals?" | `get_day_balance` |
| "What do I log most often?" | `list_my_foods` (`source: "frequent"`) |
| "Add skyr to my favourites." | `search_food` → `set_favorite_food` |
| "Remove it from my favourites." | `list_my_foods` → `set_favorite_food` (`favorite: false`) |
| "Copy all of yesterday to tomorrow." | `copy_day` |
| "Save this recipe from the photo as a meal." | `search_food` → `create_meal` |
| "Log my carrot cake for dinner." | `list_my_meals` → `log_meal` |
| "I had one slice of the carrot cake (it has 14 portions)." | `list_my_meals` → `log_meal` with `portions` = 1 |
| "I had about a quarter of that soup." | `list_my_meals` → `log_meal` with `percent` = 25 |
| "I ate 350 g of the goulash." | `get_meal_details` → `log_meal` with `grams` = 350 |
| "Delete that saved recipe." | `list_my_meals` → `delete_meal` (after confirmation) |
| "Delete today's walk." | `get_day_entries` → `delete_activity` |
| "Delete the note on lunch." | `get_day_entries` → `delete_diary_note` |
| "How did my weight develop this month, and how far am I from my goal?" | `get_weight_history` |
| "Estimate from the last six weeks how much I really burn." | `get_energy_model` with `weeks` |
| "Set macros to 30 % protein, 40 % carbs and 30 % fat." | `get_goals` → `update_goals` (percentages only for all three macros together) |
| "Remove my own basal and go back to the site's calculation." | `get_goals` → `update_goals` (`null` clears an own value) |
| "Log my favourite oatmeal for breakfast." | the `log_favorite` prompt |
| "Show the raw daily totals and weekly charts as the site sends them." | `get_day_summary` |
| "How am I doing against my goals over the last 14 days, and what does the site advise?" | `get_goal_analysis` |
| "Where does most of my salt come from?" | `get_goal_analysis` (sources) or `get_nutrient_ranking` with `sodium` |
| "How much did I drink this week?" | `get_hydration` |
| "How much alcohol did I drink this month, and from what?" | `get_nutrient_ranking` with `alcohol` |
| "Record my waist as 94 cm." | `list_tracked_measurements` → `add_tracked_measurement` |
| "How are my waist and body fat % changing?" | `list_tracked_measurements` |
| "Delete yesterday's waist value." | `list_tracked_measurements` → `delete_tracked_measurement` (after confirmation) |
| "That quark belongs to breakfast, not lunch." | `get_day_entries` → `move_diary_entry` |
| "Move dinner from today to tomorrow." | `get_day_entries` → `move_diary_entry` with `to_date` |
| "Find a dinner under 500 kcal per 100 g with at least 10 g of protein." | `search_recipes` |
| "How is that recipe made, and how many kcal per portion?" | `get_recipe` |
| "Log that recipe for Friday's dinner, one portion." | `search_recipes` → `get_recipe` → `log_recipe` with `portions` = 1 and `date` (after confirming) |
| "Save that recipe, I'll make it often." | `save_recipe` |
| "Which foods have at least 20 g of protein and under 100 kcal?" | `browse_foods` |
| "What do I usually exercise?" | `list_my_activities` (`source: "frequent"`) |
| "I had a schnitzel with potatoes in a restaurant, about 900 kcal and 40 g of protein." | `log_custom_food` |
| "Log an hour of dancing, my watch showed 380 kcal." | `log_custom_activity` |
| "Rename that recipe to Quick soup and make it 4 portions." | `list_my_meals` → `update_meal` |
| "In that soup use 200 g of celery instead of the carrot." | `list_my_meals` → `get_meal_details` → `change_meal_ingredients` |
| "Log my favourite swim for 45 minutes." | `list_my_activities` → `log_activity` |
| "Add swimming to my favourite activities." | `search_activity` → `set_favorite_activity` |
| "Every Monday and Thursday I walk for 40 minutes." | `search_activity` → `add_regular_activity` (after confirmation) |
| "What is in my weekly routine?" | `list_regular_activities` |
| "Take the Monday swim out of my routine." | `list_regular_activities` → `delete_regular_activity` |
| "That swim yesterday lasted 45 minutes, not 30." | `get_day_entries` → `update_activity` |
| "Save today as a template called Usual day." | `save_day_as_template` |
| "Write the template Usual day into tomorrow." | `list_day_templates` → `list_day_templates` (with `template_id`) → `apply_day_template` |
| "Delete the template Usual day." | `list_day_templates` → `delete_day_template` (after confirmation) |

### How writes are guarded

- Tools that change or delete an existing record (`update_*`, `delete_*`) always **re-read the day first** and check that the `entry_id`, `activity_id` or `note_id` is really on it. Only **one** item is changed or deleted per call; a comma-separated list of ids is refused.
- After a write the day is **re-read** and the result (`confirmed_gone`, `entries_added_to_target_day`, …) goes back to the agent. If only that follow-up read fails, the write is **not reported as an error**, so the agent doesn't repeat it; the result is `null` with a note to check it.
- `update_goals` reads the profile fresh, changes only the fields passed and sends the rest of the form back as it came (the site saves the whole form at once). Out-of-range values and impossible combinations (for example percentages for only some macros, or a sum above 100) are refused before anything is sent. After the write the profile is read again and any field the site did not take is reported.
- Every tool that takes a date rejects days that do not exist; the site silently rolls `31.02.2026` over to 3 March.
- `delete_tracked_measurement` only takes the id of a value the site has just listed as a tracked measurement. The site deletes weights through the same route, so any other id is refused before anything is deleted. A new tracker is started with the value for today (the form has no date), so a past date is refused for it.
- `add_regular_activity` and `apply_day_template` are deliberately marked as not idempotent and their descriptions tell the agent so. The routine refuses a duplicate on the same weekday, a template is written to at most 7 days at a time, and the result reports `applied` only when every day gained exactly the number of foods the template holds. `delete_regular_activity` and `delete_day_template` only take an id the site has just listed.
- `move_diary_entry` first finds the line on the given day, moves it one step at a time (day, then meal) and reads the result back. If the line did not land where it should, `confirmed` is not `true`.
- Copying and adding notes or activities is not idempotent. The tool descriptions tell the agent so, and a failed `copy_day` reports what was already copied.

### Limits and cache

| Tool | Longest range |
|---|---|
| `get_diary_range` | 14 days (every entry, brief; `detail: "full"` for all nutrients) |
| `export_diary_csv` | 31 days |
| `get_nutrient_ranking`, `get_balance_range` | 90 days (aggregates only) |
| `get_goal_analysis`, `get_hydration` | 366 days (the site computes it, in one request) |
| `list_tracked_measurements` | 3 years |
| `search_recipes`, `browse_foods`, `browse_activities` | 25 items per page |
| `apply_day_template` | 7 days per call |

Days are fetched four at a time and every request to the site has a 20 s limit: when the site does not answer, the tool ends with a clear error instead of hanging, and a read-only tool also stops when the agent cancels the call. Writes are never abandoned half-way; after a timeout the error says the write may have landed and should be checked. Days that are over are **kept in memory for 5 minutes**, so a repeated query over a long range is fast (30 days: ~3 s → ~0.2 s). Today and the future are never cached, every write made through this server empties the cache, and the reads that verify a write bypass it. A change made outside this server (in the app) can therefore take up to 5 minutes to show in past days.

### Smoke test

The shape of the site's responses is inferred from observation, not documentation, and the site can change it. `scripts/smoke.mjs` runs the client against your real account to check it still understands the replies:

```bash
npm run build
export KT_EMAIL='you@example.com' KT_PASSWORD='your-password'
npm run smoke              # read-only
npm run smoke -- --write   # also the write paths, see below
```

With `--write`, every write happens on **tomorrow only**, which must be completely empty (the script stops otherwise). It logs and edits a food, adds notes and an activity, copies a meal — and deletes all of it again; it temporarily adds a test activity to the favourites and to the weekly routine (Saturday, Sunday) and changes the duration of a logged activity; it saves tomorrow as a template, writes it to the day after tomorrow and deletes it (everything is removed again); it starts a test "Obvod krku" (neck) tracker (only when you do not track it yet), records and deletes a value, and finally deletes the whole test tracker; it moves a test line to another meal and, if the day after tomorrow is empty too, to that day and back; it adds and removes a favourite food that was not one, and re-saves the latest weight with its own value. It also temporarily changes the drinking goal, an own basal and one carbohydrate goal, checks they show up in the diary's energy goal, puts them back and compares the whole goals block with its original state (including checking that saving the profile did not add a weigh-in). It re-scales lines logged from your own saved recipe and from a public recipe, changes and removes single ingredients (the lines are deleted again), and logs an activity from the activity table to check how the diary credits it. It ends by checking tomorrow is empty again. Today and earlier days are never modified. Exit code 1 means a check failed.

### Not implemented yet

The site can do more than is offered here. Deliberately missing: custom foods and activities saved to the database (the site has no private list for them; its only route is a suggestion to the public database, which moderators review and every user then sees, so it is not made on your behalf; they can only be logged as one-offs), the site's achievements (it hands them out as one-time pop-ups), activities inside a day template and scaling the portions when a template is written (the site did not take them in testing), the shape of a non-empty list of "most common activities" (it is read, but could not be checked on a non-empty list), setting the clock time of a food or an activity, deleting a whole measurement tracker (single values can be deleted), custom measurements beyond the site's 14 kinds, e-mail, password and other account settings, the "activities raise nutrient needs" switch, and the site's native XLS/PDF export (`export_diary_csv` replaces it). Drinks are ordinary foods (for example "voda čistá" in millilitres); the site has no separate litre entry.

**Diary sharing** (Settings → Sharing) lets the site give another person (a dietitian, family) access to your diaries, statistics and notes, optionally for a limited period or even with permission to write into your diary. It is deliberately not offered through the agent: it is a third party's access to health data, and a change like that should be made knowingly by you in the site's settings, not in passing in a conversation.

### Recipes: quantities

The site calls a saved recipe a *meal*. `create_meal` composes one from
existing foods, so "3 eggs and 200 ml milk" becomes a single reusable item
rather than two entries typed out every time.

Quantities follow the same rule as `log_food`: `amount` counts **units**, not
grams. Omitting `unit_id` selects the food's own base unit, which is grams for
solids and millilitres for liquids — what recipes are normally written in. Pass
a `unit_id` from `get_food_portions` and the count multiplies it, so 2 of
`porce (250 ml)` is 500 ml. Getting this backwards is easy: an early test asked
for 100 of the `100 ml` unit and quietly created a recipe containing ten litres
of milk.

## How it works

kaloricketabulky.cz is a Spring MVC app where every route also answers JSON if you append `?format=json`, returning a `{code, data, message}` envelope. There is no official or documented API — these endpoints were recovered from the site's own frontend JavaScript. See `src/kt/client.ts` for the full map.

```
Agent  ──OAuth 2.1──►  kt-mcp  ──JSESSIONID──►  kaloricketabulky.cz
       ──MCP/HTTPS─►
```

Two credentials, doing different jobs:

| Secret | Guards |
|---|---|
| `MCP_AUTH_PASSWORD` | Who may connect this server to an agent. You type it once in a browser during the OAuth consent step. |
| `KT_PASSWORD` | The kaloricketabulky.cz account the tools write to. Never leaves the server. |

### What happens when you connect

You never create or copy a token by hand — OAuth does it for you:

1. You put your **kaloricketabulky.cz login** (`KT_EMAIL` / `KT_PASSWORD`) and a
   **passphrase you invent** (`MCP_AUTH_PASSWORD`) into the server's environment
   (`.env`). The kaloricketabulky.cz credentials stay on your server; the agent
   never sees them.
2. In your agent you add the connector URL, `https://<your-host>/mcp`. The agent
   introduces itself to your server: either by the URL of its metadata document
   (Client ID Metadata Document, the recommended way, used by Claude and Codex)
   or through dynamic client registration for older clients.
3. A browser page opens — your server's consent screen. You type
   `MCP_AUTH_PASSWORD` once.
4. Your server mints a unique, random access token and hands it to the agent,
   which stores it and refreshes it automatically. From then on every tool call
   is authenticated with that token.

Because every person runs their own instance, every token is theirs alone: your
server knows only your diary and only mints tokens for whoever knows your
passphrase. Nothing is shared between installations, and there is no central
service.

## Local development

```bash
npm install
cp .env.example .env      # fill in your credentials
npm run build
npm test

set -a; source .env; set +a
PUBLIC_URL=https://localhost:8092 node dist/index.js
```

`GET /healthz` returns the resolved public MCP endpoint, which is the quickest way to confirm `PUBLIC_URL` is what you think it is.

## Self-hosting

> ⚠️ The server should run around the clock — on a PC that sleeps, scheduled
> logging fails. Details and recommendations in [HOSTING.md](HOSTING.md).

The reference deployment uses Docker, nginx, and a free Cloudflare Tunnel — no inbound port is opened on your host or router. Any other way of putting an HTTPS hostname in front of the container works too; the tunnel is just the cheapest safe default.

Request path:

```
Cloudflare → cloudflared (host network) → 127.0.0.1:80 → nginx → kt-mcp:8092
```

nginx publishes on the host loopback only and `cloudflared` dials out. The nginx config
(`deploy/nginx.conf.template`) disables proxy buffering, without which Server-Sent
Events would be held until the stream closed and tool calls would stall.

**1. Create the tunnel** (once), in the Cloudflare Zero Trust dashboard → Networks → Tunnels:

- Create a tunnel, copy the **tunnel token**.
- Add a public hostname with service **`HTTP`** → **`localhost:80`**. The
  stack's `cloudflared` runs in host network mode, so `localhost:80` is the
  nginx published on the host loopback. Plain `http`, because the tunnel
  terminates TLS.

The hostname you choose is referred to below as `<your-host>`; any domain on
your Cloudflare account works, and nothing in the code is tied to it.

**2. Build the image**, from this directory:

```bash
docker compose build
```

**3. Deploy the stack.** `deploy/stack.yml` is the runtime compose file (works standalone or as a Portainer stack); set these environment variables:

| Variable | Value |
|---|---|
| `KT_EMAIL` / `KT_PASSWORD` | Your kaloricketabulky.cz login |
| `MCP_HOSTNAME` | `<your-host>` — the bare hostname, no scheme. nginx renders it into its config at start-up |
| `MCP_AUTH_PASSWORD` | A long passphrase you choose (min 12 chars) |
| `PUBLIC_URL` | `https://<your-host>` — must match the tunnel hostname exactly |
| `TUNNEL_TOKEN` | From step 1 |

Keep `docker-compose.yml` and `deploy/stack.yml` in sync — the first builds the image, the second runs it.

**4. Check the deployment** before wiring it into an agent:

```bash
./scripts/verify-deployment.sh https://<your-host>
```

**5. Connect your agent.** In Claude: Settings → Connectors → Add custom connector → enter `https://<your-host>/mcp`. The agent registers itself, opens the consent page, and you enter `MCP_AUTH_PASSWORD` once. Other MCP clients follow their own "add remote MCP server" flow with the same URL, for example:

```bash
# Claude Code
claude mcp add --transport http kaloricketabulky https://<your-host>/mcp

# Codex: add to ~/.codex/config.toml
#   [mcp_servers.kaloricketabulky]
#   url = "https://<your-host>/mcp"
# then log in (the consent page opens):
codex mcp login kaloricketabulky
```

Every tool carries `readOnlyHint` / `destructiveHint` annotations, so a client can run reads without asking and confirm writes (in Codex, for example, `default_tools_approval_mode = "writes"`).

### Changing the domain later

The hostname is not baked into the image — only `PUBLIC_URL` and the tunnel's
public hostname need to agree. To move:

1. Point the tunnel's public hostname at the new domain (or create a new tunnel
   and swap `TUNNEL_TOKEN`).
2. Update `PUBLIC_URL` on the stack and redeploy.
3. Re-run the verification script, then remove and re-add the connector in
   your agent.

Step 3 is required: `PUBLIC_URL` is the OAuth issuer and the RFC 8707 resource
identifier, so tokens issued under the old hostname are correctly rejected
after the move.

### Stuck, or nowhere to run it?

If you hit a wall self-hosting, open a [GitHub issue](../../issues) — happy to
help you get unstuck, that's what the issue tracker is for.

Self-hosting does need a machine that is always on (see
[HOSTING.md](HOSTING.md)) and a Cloudflare account. If you have no way to run
it at all, you can reach me at **kt-mcp@stanwhy.me** and we can figure
something out — just know that running a private instance means real server
costs, which would be yours to cover.

## Authentication

The server is its own OAuth 2.1 authorization server, implementing what the MCP spec requires of a protected resource:

- `/.well-known/oauth-protected-resource/mcp` — RFC 9728 discovery
- `/.well-known/oauth-authorization-server` — RFC 8414 discovery
- `/authorize`, `/token`, `/register`, `/revoke` — authorization code + PKCE (S256), refresh-token rotation, token revocation
- **Client ID Metadata Documents**: the `client_id` can be the https URL of the client's metadata document, which the server fetches (https only, public addresses only — checked at connection time — no redirects, at most 5 kB and 5 s) and checks that it names itself and is a public client. Dynamic client registration (`/register`) stays for older clients, capped at 50 stored clients.
- The authorization response carries `iss` (RFC 9207) and tokens are bound to the `/mcp` resource (RFC 8707).

Access tokens live 30 days and are persisted to `/data` on a volume, so redeploying does not force you to reconnect. The state file stores only their SHA-256 hashes, so a leaked file does not leak working tokens. A state file from an older version is converted at startup and tokens issued before keep working.

### What the passphrase protects

`MCP_AUTH_PASSWORD` is the only way to obtain a token. Every request to `/mcp`
requires a valid bearer token, and tokens are minted solely by the consent form
after a constant-time comparison against that passphrase. Verified by audit
(`scripts/security-audit.sh`): unauthenticated and forged-token calls are
rejected, fabricated authorization codes and refresh tokens are rejected, no
public endpoint exposes a credential, and no verb or path variation reaches the
tools without a token.

Two things are public by design and safe to be so: OAuth discovery documents
(the spec requires them) and client registration (metadata documents and dynamic registration). Registering a client
gets an attacker no further — they still cannot obtain a token without the
passphrase.

Brute force is bounded by limits of 10 wrong passwords and 100 requests per 15 minutes on `/authorize`.
That limiter keys on client IP, so nginx **overwrites** `X-Forwarded-For` with
Cloudflare's verified `CF-Connecting-IP` and the app trusts exactly one proxy
hop. Appending to a caller-supplied header instead — or setting
`trust proxy: true` — lets an attacker forge a fresh bucket per request and
removes the limit entirely.

Residual risks worth knowing: anyone holding the passphrase has full access;
tokens cannot be revoked individually short of deleting `/data/oauth-state.json`;
and because client registration is open, a phishing link to the consent page
could capture the passphrase if you typed it there — before authorizing, check
the client and above all the address the form will send you to (the page shows
it). A dynamically registered client's name is whatever it declared; for a
client with a metadata document the page shows the domain that publishes it.

## Caveats

- **Undocumented upstream.** Dine4Fit guarantees nothing here; a frontend refactor could change payload shapes without warning. The client throws on anything unexpected rather than guessing, so breakage surfaces as a loud error rather than a wrong calorie count.
- **`md5(password)` is password-equivalent.** The site hashes the password client-side, so the hash is as sensitive as the password. Treat `KT_PASSWORD` accordingly.
- **One account per instance.** The server logs into a single kaloricketabulky.cz account. Two people, two containers.
- **Personal use.** Automating entry into your own account is a far softer position than bulk scraping, but it is still outside anything Dine4Fit has sanctioned. Keep the request rate human, and don't build a competing client on it.
- **`get_day_summary` does not contain individual entries.** It returns day totals, goals, profile values and weekly charts, and passes the site's response through unmodified because its shape isn't fully documented. The entries come from `get_day_entries` and `get_diary_range`, which read `/user/diary/{dd.MM.yyyy}/get`, the endpoint the site's own diary page uses.
- **Reading a day's entries is based on observation, not documentation.** The response shape was derived from one account over 30 days, and the client throws on any deviation. The site sends the quantity only as display text (`3 x kus (19 g)`); `quantity.raw` is always that text, and the numbers derived from it are `null` when it could not be read (some entries have no quantity at all). A saved recipe is recognised by the line carrying a saved-meal id, which has been confirmed on only a handful of entries. An empty day cannot tell "ate nothing" from "logged nothing". The day-level totals the site sends in the same response were 0 on days that had entries, so they are not used.
- **Every tool that takes a date rejects days that do not exist.** The site silently rolls `31.02.2026` over to 3 March, so a write or read would land on a different day.
- **How the site works out goals (measured on a real account).** Maintenance intake = basal metabolism × activity level; in "lose" mode the goal is a fixed 15 % lower. Changing the activity level from 1.2 to 1.375 raised the goal from 1,783 to 2,043 kcal; an own basal of 1,600 lowered it to 1,632. **An own energy goal switches the model off:** the site then shows no maintenance intake or deficit and reports the goal itself as "energy spent". Days on which the account had an own goal are therefore left out of `site_expenditure` in `get_energy_model`. The "computed" values in the profile form are not recalculated once an own basal is set, which is why `get_goals` also returns `in_use_today` from the day balance. The site stores energy in kJ, so a value can come back off by one (1,750 → 1,749).
- **`get_energy_model` is an estimate, not a measurement.** It needs a nearly complete diary and several weigh-ins under comparable conditions; day-to-day water swings of a kilogram can outweigh real change over a short period. The result always carries a confidence, the margin of the weight trend and a list of caveats. Days with nothing logged are skipped, so with an incomplete diary the real intake and expenditure are higher than shown.
- **Writing goals was verified live on a real account**: the drinking goal, an own basal and a carbohydrate goal were changed, showed up in the diary's energy goal, and were then put back to their original state; saving the profile did not add a weigh-in. Not verified: setting macros as percentages, changing the goal mode (lose/maintain/gain), and an own energy goal beyond an immediate revert.
- **Writes use the endpoints the site's own pages use and were verified live on a real account**, always reversibly: changing a quantity (including switching unit) and deleting an entry, copying a meal, adding and deleting a note (whole-day and per-meal), adding and deleting an activity, adding and removing a favourite food. `log_weight` was verified only by re-saving the same value for the same date (the site keeps one value per date; writing a new value could not be undone, so it was not tried). Not verified: deleting a line logged from a saved recipe, a `copy_day` over more than the test covered, and activities measured in a unit other than hours (`log_activity` refuses those).
- **Recipe lines can be edited, with one exception.** `update_recipe_entry` posts the site's own edit form for the line and was verified live on lines from a saved and from a public recipe: the line keeps its id, meal and a site-written label, and its energy matches the new share to within rounding. For a few recipes the site answers the edit form with an error (seen on a recipe whose ingredient has no unit); the tool then says so, and the way out is to delete the line and log it again. A share (portions, grams, percent) is worked out from the whole recipe, so a recipe changed after the line was logged is refused for a share, but single ingredients can still be changed.
- **The activity table's per-minute figure is not what the diary credits.** An hour of an activity is logged as the table's hourly figure minus the resting energy (basal / 24 per hour), measured on a real account for two activities to the nearest kcal.
- **The site deletes through a plain `GET`.** So the `delete_*` tools always check that the id is on the given day before deleting and re-read the day afterwards.
- **Balance.** `planned_deficit` is the site's "Kalorický deficit", i.e. goal minus maintenance intake, not how the day actually came out; the actual difference is `net_balance` (intake minus output, computed by the server). An intake of 0 means nothing was logged; the site cannot tell "ate nothing" from "logged nothing", so the averages in `get_balance_range` cover only days with a non-zero intake. When maintenance intake is unavailable, output and net balance are `null`; target and remaining can still be available. `output_days` and `net_balance_days` report the logged days used for each average.
- **Recipe details** look up each ingredient's nutrition separately (one request per ingredient). An ingredient the site gives no figures for has `null`, and the totals then cover the known ones only.
- **Day notes carry the whole user record.** The site's response attaches the e-mail and a password hash to every note. The client reads only the `id`, `text` and date and passes nothing else on. Activities from different sources (phone, watch) can overlap. The `drinkRegime` field was always 0 over 30 days, so it is not exposed.
- **Part of a recipe is logged the way the site does it.** The server never scales a recipe itself: the site's dialog rescales every ingredient's amount in the browser and posts the form with the changed ingredient amounts; the top-level `count` and unit alone are not used for the calculation (which is why an earlier attempt using only them always logged the whole recipe). `log_meal` does the same: the share (`portions` / `grams` / `percent`) is applied to the original amount of every selected ingredient. The chosen unit and amount are posted too, so the diary line reads exactly like one typed on the site ("126 x 1 g", "0,84 x porce", "50%"), and the result compares its energy with the matching share of the whole recipe's energy (`energy_matches`). At most ten times the recipe can be logged. Grams are only accepted when the site states a weight for every ingredient and their sum matches the recipe's weight (within 2 %); otherwise the write is refused and `portions` or `percent` is used. `portions` needs the recipe to have a portion count (see `get_meal_details`; set it with `update_meal`).

## License

[MIT](LICENSE). The food database and the kaloricketabulky.cz service belong to Dine4Fit, a.s. — this licence covers only the code in this repository.
