import unittest
from unittest.mock import patch

from fastapi import HTTPException

from main import AgentConfig, ResolvedSkill, build_messages, require_service_token, validate_provider_url


class AgentPromptTests(unittest.TestCase):
    def test_build_messages_keeps_guardrails_and_agent_preferences(self):
        agent = AgentConfig(
            name="Visual Director",
            role="Cinematographer",
            instructions="Prefer deliberate camera movement.",
            skills=["Shot composition"],
            preferences={"lens": "35mm", "framing": "medium-wide"},
        )

        messages = build_messages(agent, "Plan the opening shot.")

        self.assertEqual(messages[0]["role"], "system")
        self.assertIn("You have no tools", messages[0]["content"])
        self.assertIn("35mm", messages[0]["content"])
        self.assertEqual(messages[1], {"role": "user", "content": "Plan the opening shot."})

    def test_selected_skill_instructions_are_loaded_into_the_prompt(self):
        agent = AgentConfig(name="Naturalistic", role="Cinematographer", skillIds=["saved-skill"])
        skill = ResolvedSkill(name="Available light", instructions="Use practical lighting motivated by the setting.")
        messages = build_messages(agent, "Plan a night scene.", [skill])
        self.assertIn("Skill: Available light", messages[0]["content"])
        self.assertIn(skill.instructions, messages[0]["content"])
        self.assertNotIn("saved-skill", messages[0]["content"])
        self.assertIn("You have no tools", messages[0]["content"])

    def test_provider_url_blocks_local_targets_by_default(self):
        with self.assertRaises(HTTPException) as raised:
            validate_provider_url("http://127.0.0.1:11434/v1")

        self.assertEqual(raised.exception.status_code, 400)

    def test_service_endpoint_requires_configured_matching_token(self):
        token = "t" * 32
        with patch.dict("os.environ", {"AI_AGENTS_SERVICE_TOKEN": token}):
            require_service_token(f"Bearer {token}")
            with self.assertRaises(HTTPException) as raised:
                require_service_token("Bearer wrong")
            self.assertEqual(raised.exception.status_code, 401)

        with patch.dict("os.environ", {"AI_AGENTS_SERVICE_TOKEN": "short"}):
            with self.assertRaises(HTTPException) as raised:
                require_service_token(f"Bearer {token}")
            self.assertEqual(raised.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
