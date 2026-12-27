RELEVANCE_WEIGHT = 60
RECENCY_WEIGHT = 40

TOPICS = {
    "Reinforcement Learning": [
        "reinforcement learning",
        "RLVR",
        "GRPO",
        "reward hacking",
        "policy optimization",
    ],
    "Language Models": [
        "large language models",
        "LLM",
        "post-training",
        "knowledge distillation",
    ],
    "Efficient Architectures": [
        "linear attention",
        "state space models",
        "recurrent memory",
        "hybrid architectures",
    ],
    "Personalization": [
        "personalization",
        "adaptive learning",
        "human feedback",
    ],
}

TOPICS.update({
    "Robotics": ["imitation learning", "robotics", "robot manipulation", "visuomotor"],
    "Multi-agent learning": ["multi-agent", "multiagent", "cooperative learning"],
    "Computer vision": ["computer vision", "image generation", "vision-language", "object detection"],
})

CATEGORIES = ["cs.LG", "cs.CL", "cs.AI", "cs.CV", "cs.RO", "cs.MA"]
VENUES = ["CVPR", "ICLR", "ICML", "NeurIPS"]
SCHEDULE = (0, 3)
DROPOUT = 0.5
SAMPLES = 3
HISTORY_DAYS = 90
POOL_LIMIT = 50
SETTINGS = {
    "quota": 10, "venueMinimum": 2, "venues": VENUES, "exploration": 2,
    "historyDays": HISTORY_DAYS, "negativePenalty": 0.15,
    "weights": {
        "scholar": [0.50, 0.30, 0.05, 0.15],
        "conference": [0.60, 0.15, 0.05, 0.20],
        "arxiv": [0.45, 0.10, 0.30, 0.15],
    },
}
