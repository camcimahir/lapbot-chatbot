# LapBot

LapBot is a chatbot built on a web interface that helps users filter through and
decide on the laptop that they want to purchase. LapBot uses a scripted
conversation that asks relevant questions to the user to filter through a JSON
data of laptops. My approach in designing this chatbot was to create an easy to
understand interface/system that the user can figure out. The idea is to have the
user go through maybe a couple loops to see how their preferences change the
outcome and reevaluate and understand the options based on that as well.

<!-- Add your two screenshots here. Update the file names/extensions if they differ. -->
| Initial screen | Conflict / failure example |
|---|---|
| ![Initial screen](initial-question.png) | ![Conflict example](failure-example.png) |

> Note: the laptop data is fictional and LLM-generated for this demo (not a real product feed).

## How the filtering works

The filter uses two steps:

1. **Filtering:** I filter the hard constraints from the laptop data such as
   budget, OS, or performance.
2. **Score:** then I rank the rest of the laptops by a score system.

## Error handling

- **Conflicting preferences** (e.g. long battery life with a small laptop): warn
  the user, and offer to adjust one preference or go back.
- **Invalid input:** remind the user this is a scripted conversation and ask them
  to pick one of the valid options below.
- **Back buttons:** if the user misclicks or wants to go back to the previous
  question for any reason, there is a button for that at any stage.

## Conversation flow

```mermaid
graph TD
    A([Welcome]) --> B{"What's the primary use?<br/>Casual · Dev · Gaming · Office"}
    B --> C["Use-specific questions<br/>(OS, GPU, refresh, webcam, form factor...)"]
    C --> D["Shared questions:<br/>size · battery · budget"]
    D --> E{"Review &amp; confirm choices"}
    E --> F{"Does any laptop<br/>match all constraints?"}
    F -->|Yes| G([Recommend top matches<br/>with reasons])
    F -->|"No (conflict)"| H["Adjust a preference<br/>or go back"]
    H --> F
    B -.->|invalid input| I["Re-ask with valid options"]
```

<details>
<summary>Detailed version of the flow</summary>

```mermaid
graph TD
    Start([Start: Welcome Customer]) --> Q1

    Q1{"Q1: What is the primary use?"}
    Q1 -->|Casual Browsing| B_Casual[Branch: Casual Browsing]
    Q1 -->|Software Dev| B_Dev[Branch: Software Development]
    Q1 -->|Gaming| B_Gaming[Branch: Gaming]
    Q1 -->|Office Use| B_Office[Branch: Office Use]

    B_Casual --> C_Form{"Regular laptop or touchscreen that folds flat?"}
    C_Form --> Node3

    B_Dev --> D_OS{"Preferred OS? (Windows, macOS, Linux)"}
    D_OS --> D_HW{"Hardware Intensity? (Light, Mid-GPU, Max-GPU)"}
    D_HW --> Node3

    B_Gaming --> G_Perf{"Performance level? (Light, Mainstream, Hardcore)"}
    G_Perf --> G_Ref{"Refresh Rate? (60Hz, 120Hz+, 240Hz+)"}
    G_Ref --> Node3

    B_Office --> O_Cam{"Need a high-quality 1080p webcam?"}
    O_Cam --> O_Disp{"Display type? (Standard vs High-Res/Eye Comfort)"}
    O_Disp --> Node3

    Node3(("Convergence: Hardware Preferences"))
    Node3 --> C_Size{"Preferred Size? (Small, Medium, Large)"}
    C_Size --> C_Batt{"Required Battery Life? (Short, Medium, Long)"}
    C_Batt --> C_Budget{"What is your budget? (Low, Mid, High)"}

    C_Budget --> Confirm{"Review summary:<br>does this look right?"}
    Confirm -->|Start over| Q1
    Confirm -->|Change an answer / Back| C_Size
    Confirm -->|Looks correct| LogicCheck

    LogicCheck{Logic & Validation Check<br>is any laptop possible?}
    LogicCheck -->|Valid: a product exists| Final([Final Output: Display Laptop Recommendation])
    LogicCheck -->|"Conflict: no product<br>matches all constraints"| Err2

    Err2["'Some of the options conflict.'<br>Adjust budget / performance /<br>battery / size, go back, or start over"]
    Err2 -->|Adjust one preference| LogicCheck
    Err2 -->|Go back| C_Budget
    Err2 -->|Start over| Q1

    AnyQuestion["Any question"] -.->|"Invalid input"| Err1["'Please pick one of the options below'<br>(re-ask same question)"]
    Err1 -.-> AnyQuestion
```

</details>

## Setup

It runs entirely in the browser, so there is nothing to install. You can just
open `index.html`. To run it from a local server (recommended):

```bash
git clone <your-repo-url>
cd chatbotAssignment

# Option A: open the file directly
xdg-open index.html      # Linux (use "open" on macOS, "start" on Windows)

# Option B: serve it locally, then visit http://localhost:8000
python3 -m http.server 8000
```
