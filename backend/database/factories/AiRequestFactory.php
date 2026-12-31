<?php

namespace Database\Factories;

use App\Enums\AiRequestStatus;
use App\Models\AiRequest;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<AiRequest>
 */
class AiRequestFactory extends Factory
{
    /**
     * 答えが届いて、まだ登録していない読み取り。
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'feature' => AiRequest::FEATURE_LIST_PHOTO,
            'status' => AiRequestStatus::Succeeded,
        ];
    }
}
