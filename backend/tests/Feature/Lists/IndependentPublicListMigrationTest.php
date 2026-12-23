<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PublicList;
use App\Models\User;
use Database\Seeders\CategorySeeder;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class IndependentPublicListMigrationTest extends TestCase
{
    use DatabaseMigrations;

    public function test_既存公開の番号と内容および通報とコピー元を移行できる(): void
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $migration = require database_path('migrations/2026_12_07_100000_make_public_lists_independent.php');
        // D-203 のいいね・コピーの表は公開内容の番号を参照するので、先に外してから D-196 の前の形に戻す
        $reactions = require database_path('migrations/2026_12_10_115845_create_public_list_reactions_tables.php');
        // D-82 の公開リストのタグの表も公開内容の番号を参照するので、同じく先に外す
        $tags = require database_path('migrations/2026_12_23_141442_create_public_list_tags_table.php');
        $tags->down();
        $reactions->down();
        $migration->down();
        $this->seed(CategorySeeder::class);

        $author = User::factory()->create();
        $source = PackingList::factory()->for($author)->create(['title' => '今のリスト']);
        $copy = PackingList::factory()->create(['source_list_id' => $source->id]);
        $publishedAt = now()->subDays(2)->startOfSecond();
        $updatedAt = now()->subDay()->startOfSecond();
        DB::table('public_lists')->insert([
            'packing_list_id' => $source->id,
            'title' => '公開時のリスト',
            'category_id' => $source->category_id,
            'published_at' => $publishedAt,
            'content_updated_at' => $updatedAt,
        ]);
        $group = DB::table('public_list_groups')->insertGetId([
            'packing_list_id' => $source->id, 'name' => '買い物', 'sort_order' => 1,
        ]);
        $item = DB::table('public_list_items')->insertGetId([
            'packing_list_id' => $source->id, 'group_id' => $group, 'name' => '牛乳', 'memo' => '低脂肪', 'sort_order' => 1,
        ]);
        $report = DB::table('list_reports')->insertGetId(['packing_list_id' => $source->id, 'reason' => 'other']);

        $migration->up();
        $reactions->up();
        $tags->up();

        $this->getJson('/api/public/lists/'.$source->id)->assertOk()
            ->assertJsonPath('data.title', '公開時のリスト')
            ->assertJsonPath('data.published_at', $publishedAt->toJSON())
            ->assertJsonPath('data.groups.0.id', $group)
            ->assertJsonPath('data.items.0.id', $item)
            ->assertJsonPath('data.items.0.group_id', $group)
            ->assertJsonPath('data.items.0.memo', '低脂肪');
        $this->assertSame($author->id, PublicList::findOrFail($source->id)->user_id);
        $this->assertTrue(PublicList::findOrFail($source->id)->content_updated_at->equalTo($updatedAt));
        $this->assertSame($source->id, $copy->fresh()->source_public_list_id);
        $this->assertDatabaseHas('list_reports', ['id' => $report, 'public_list_id' => $source->id]);
    }
}
